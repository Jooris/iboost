import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { and, asc, eq, gt, inArray, notInArray, sql } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import type { LatLng } from '../common/geo.js';
import type { Database, Tx } from '../db/database.js';
import {
  dayPlanChanges,
  dayPlans,
  items,
  jobItems,
  jobs,
  jobStatuses,
  planningChanges,
  projects,
  routeStopJobs,
  routeStops,
  stockLevels,
  stockLocations,
  users,
  vans,
  warehouses,
  type DayPlanBreak,
  type DayPlanWarning,
} from '../db/schema.js';
import { JobStatusService } from '../jobs/job-status.service.js';
import { defaultJobStatusId } from '../jobs/phase-defaults.js';
import { SettingsService } from '../settings/settings.service.js';
import { localDate, type WorkCalendar } from '../workflow/working-days.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import { DayPlanChanged, type DayPlanChange } from './day-plan-changed.event.js';
import { DayPlansService } from './day-plans.service.js';
import { InstallerScheduleService } from './installer-schedule.service.js';
import type { PlanningMove } from './planning.schemas.js';
import { writeRoute } from './route-writer.js';
import { restrictionWindows } from './solver/restriction.js';
import { daysBetween, simulateDay, type DayBreak, type DaySimulation } from './solver/simulate-day.js';
import type { ItemSize, Quantities, SolverInstaller, SolverJob } from './solver/types.js';
import { TravelTimes } from './travel/travel-times.js';
import { zonedInstant } from './zoned-time.js';

type PlanStatus = (typeof dayPlans.$inferSelect)['status'];

/** A warning about a change by hand; the planner may save it anyway with `force`. */
export type PlanEditWarning =
  | (DayPlanWarning & { installerId: string; date: string; dayPlanId: string | null })
  | { code: 'PUBLISHED_PLAN'; plans: { installerId: string; date: string; dayPlanId: string | null }[] };

/** Phases in which a job may still be moved or taken out of a plan. */
const MOVABLE = new Set(['REQUESTED', 'PLANNED']);

/** One job stop: the jobs at one project, in order. */
interface Group {
  routeStopId: string | null;
  projectId: string;
  jobIds: string[];
  /** Work has started here (arrived, or a job past planned): it stays where it is. */
  passed: boolean;
}

interface OldStop extends Group {
  routeStopId: string;
  plannedArrival: Date;
}

/** One installer's day touched by the change, before and after. */
interface Day {
  installerId: string;
  date: string;
  plan: { id: string; status: PlanStatus; vanId: string; breaks: DayPlanBreak[]; warnings: DayPlanWarning[] } | null;
  before: OldStop[];
  after: Group[];
  /** The stop lands in this day. */
  receives: boolean;
  vanId: string;
  /** The day's breaks after the change. */
  breaks: DayPlanBreak[];
  sim?: DaySimulation;
  warnings: DayPlanWarning[];
}

type Edit = {
  /** What moves; null when only the breaks of `breaks.planId` change. */
  source: { routeStopId: string } | { jobIds: string[] } | null;
  target: { installerId: string; date: string; position: number } | null;
  force: boolean;
  /**
   * The installer changes their own published day: status moves are made on their behalf (not
   * through the planner's transitions), the change is not announced to them as a planner's
   * change, and work taken in or out is listed for the planner (planning_changes).
   */
  byInstaller?: boolean;
  /** New breaks for a plan. */
  breaks?: { planId: string; breaks: DayPlanBreak[] };
};

/** The outcome of a change by hand, as the API answers it. */
export interface PlanEditOutcome {
  dayPlans: Awaited<ReturnType<DayPlansService['byIds']>>;
  removedDayPlanIds: string[];
  warnings: PlanEditWarning[];
}

/**
 * Changes day plans by hand: moves a stop (to another place, day or installer), plans open
 * jobs on a chosen day, or takes a stop out of its plan. Works on drafts and published plans.
 * Problems are warnings, not refusals: without `force` the change is refused with 409 and its
 * warnings, with `force` it is saved. Times, driving and loads are always recalculated.
 */
@Injectable()
export class PlanEditsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly schedules: InstallerScheduleService,
    private readonly jobStatus: JobStatusService,
    private readonly dayPlans: DayPlansService,
    private readonly travel: TravelTimes,
    private readonly events: EventEmitter2,
  ) {}

  move(actor: Actor, input: PlanningMove): Promise<PlanEditOutcome> {
    const source = 'routeStopId' in input ? { routeStopId: input.routeStopId } : { jobIds: [...new Set(input.jobIds)] };
    return this.edit(actor, { source, target: { installerId: input.toInstallerId, date: input.toDate, position: input.position }, force: input.force ?? false });
  }

  unplan(actor: Actor, routeStopId: string, force: boolean): Promise<PlanEditOutcome> {
    return this.edit(actor, { source: { routeStopId }, target: null, force });
  }

  /** The installer moves a stop within their own day, or takes open work from the backlog into it. */
  moveInOwnDay(actor: Actor, plan: { installerId: string; date: string }, source: { routeStopId: string } | { jobIds: string[] }, position: number, force: boolean) {
    return this.edit(actor, { source, target: { installerId: plan.installerId, date: plan.date, position }, force, byInstaller: true });
  }

  /** The installer takes a stop out of their own day: its jobs are to be planned again. */
  unplanFromOwnDay(actor: Actor, routeStopId: string) {
    return this.edit(actor, { source: { routeStopId }, target: null, force: true, byInstaller: true });
  }

  /** Replaces the breaks of a plan; the day is driven again with them. */
  setBreaks(actor: Actor, planId: string, breaks: DayPlanBreak[], byInstaller: boolean) {
    return this.edit(actor, { source: null, target: null, force: true, byInstaller, breaks: { planId, breaks } });
  }

  private async edit(actor: Actor, edit: Edit): Promise<PlanEditOutcome> {
    const calendar = await this.settings.workCalendar();
    if (edit.target && edit.target.date < localDate(new Date(), calendar.timeZone)) {
      throw new BadRequestException('A stop can be planned from today on');
    }
    const outcome = await this.db.transaction(async (tx) => {
      // The same lock as a planning run: a run replaces drafts and would undo this.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('immoboost.planning'))`);
      const { moving, sourcePlan } = await this.source(tx, edit);
      const days = await this.days(tx, edit, moving, sourcePlan);
      await this.simulate(tx, days, calendar);

      const warnings = this.warnings(days, moving, sourcePlan, edit.byInstaller);
      // Only the planner may go against a project's planning restriction.
      if (edit.byInstaller && warnings.some((w) => w.code === 'RESTRICTION')) {
        throw new WorkflowError('This would do work outside the days or hours its project allows; ask the planner');
      }
      if (warnings.length > 0 && !edit.force) {
        throw new ConflictException({ statusCode: 409, error: 'Conflict', message: 'The change has warnings; send force to save it anyway', warnings });
      }
      return { ...(await this.save(tx, actor, edit, days, moving, sourcePlan)), warnings };
    });

    for (const event of outcome.events) this.events.emit(DayPlanChanged.event, event);
    return {
      dayPlans: await this.dayPlans.byIds(outcome.planIds),
      removedDayPlanIds: outcome.removedPlanIds,
      warnings: outcome.warnings,
    };
  }

  /** The stop to move or take out, or the open jobs to plan; refused when that can't be done. */
  private async source(tx: Tx, edit: Edit): Promise<{ moving: Group; sourcePlan: Day['plan'] }> {
    if (!edit.source) {
      const [plan] = await tx.select().from(dayPlans).where(eq(dayPlans.id, edit.breaks!.planId)).for('update');
      if (!plan) throw new NotFoundException('Day plan not found');
      if (plan.status === 'DONE') throw new WorkflowError('This day plan is done');
      return { moving: { routeStopId: null, projectId: '', jobIds: [], passed: false }, sourcePlan: { id: plan.id, status: plan.status, vanId: plan.vanId, breaks: plan.breaks, warnings: plan.warnings } };
    }
    if ('routeStopId' in edit.source) {
      const [stop] = await tx.select().from(routeStops).where(eq(routeStops.id, edit.source.routeStopId));
      if (!stop || stop.type !== 'JOB' || !stop.projectId) throw new NotFoundException('Stop not found');
      const [plan] = await tx.select().from(dayPlans).where(eq(dayPlans.id, stop.dayPlanId)).for('update');
      if (plan.status === 'DONE') throw new WorkflowError('This day plan is done');
      const stopJobs = await tx
        .select({ id: jobs.id, phase: jobStatuses.phase })
        .from(routeStopJobs)
        .innerJoin(jobs, eq(jobs.id, routeStopJobs.jobId))
        .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
        .where(eq(routeStopJobs.routeStopId, stop.id))
        .orderBy(asc(routeStopJobs.sequence));
      if (stop.arrivedAt || stopJobs.some((j) => !MOVABLE.has(j.phase) && j.phase !== 'CANCELLED')) {
        throw new WorkflowError('Work at this stop has started');
      }
      if (edit.target && stopJobs.some((j) => j.phase === 'CANCELLED')) {
        throw new WorkflowError('A job at this stop is cancelled; take the stop out of the plan instead');
      }
      return {
        moving: { routeStopId: stop.id, projectId: stop.projectId, jobIds: stopJobs.map((j) => j.id), passed: false },
        sourcePlan: { id: plan.id, status: plan.status, vanId: plan.vanId, breaks: plan.breaks, warnings: plan.warnings },
      };
    }

    const jobIds = edit.source.jobIds;
    const rows = await tx
      .select({ id: jobs.id, phase: jobStatuses.phase, projectId: jobs.projectId, location: projects.location })
      .from(jobs)
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(inArray(jobs.id, jobIds));
    if (rows.length !== jobIds.length) throw new NotFoundException('Job not found');
    if (rows.some((j) => j.phase !== 'REQUESTED')) throw new WorkflowError('Only requested jobs can be planned; this one is cancelled or under way');
    const planned = await tx.select({ jobId: routeStopJobs.jobId }).from(routeStopJobs).where(inArray(routeStopJobs.jobId, jobIds));
    if (planned.length > 0) throw new WorkflowError('This job is in a plan already: move its stop instead');
    if (new Set(rows.map((j) => j.projectId)).size > 1) throw new BadRequestException('Jobs at one stop must be at the same project');
    if (!rows[0].location) throw new WorkflowError('The project has no location on the map');
    return { moving: { routeStopId: null, projectId: rows[0].projectId, jobIds, passed: false }, sourcePlan: null };
  }

  /** The days touched: the stop's own day and the one it goes to, with their stops after the change. */
  private async days(tx: Tx, edit: Edit, moving: Group, sourcePlan: Day['plan']): Promise<Day[]> {
    const days: Day[] = [];
    if (sourcePlan) {
      const [row] = await tx.select({ installerId: dayPlans.installerId, date: dayPlans.date }).from(dayPlans).where(eq(dayPlans.id, sourcePlan.id));
      const before = await this.stopsOf(tx, sourcePlan.id);
      const breaks = edit.breaks?.planId === sourcePlan.id ? edit.breaks.breaks : sourcePlan.breaks;
      days.push({ ...row, plan: sourcePlan, before, after: before.filter((s) => s.routeStopId !== moving.routeStopId), receives: false, vanId: sourcePlan.vanId, breaks, warnings: [] });
    }
    const target = edit.target;
    if (!target) return days;

    let day = days.find((d) => d.installerId === target.installerId && d.date === target.date);
    if (!day) {
      const [installer] = await tx
        .select({ id: users.id, vanId: vans.id, home: vans.location })
        .from(users)
        .leftJoin(vans, and(eq(vans.installerId, users.id), eq(vans.active, true)))
        .where(and(eq(users.id, target.installerId), eq(users.role, 'INSTALLER'), eq(users.active, true)));
      if (!installer) throw new NotFoundException('Installer not found');
      if (!installer.vanId) throw new WorkflowError('This installer has no van');
      if (!installer.home) throw new WorkflowError("This installer's van has no home base on the map");
      const [plan] = await tx
        .select()
        .from(dayPlans)
        .where(and(eq(dayPlans.installerId, target.installerId), eq(dayPlans.date, target.date)))
        .for('update');
      if (plan?.status === 'DONE') throw new WorkflowError('This day plan is done');
      const before = plan ? await this.stopsOf(tx, plan.id) : [];
      day = {
        installerId: target.installerId,
        date: target.date,
        plan: plan ? { id: plan.id, status: plan.status, vanId: plan.vanId, breaks: plan.breaks, warnings: plan.warnings } : null,
        before,
        after: [...before],
        receives: false,
        vanId: plan?.vanId ?? installer.vanId,
        breaks: plan?.breaks ?? [],
        warnings: [],
      };
      days.push(day);
    }
    if (target.position > day.after.length) {
      throw new BadRequestException(`The position is at most ${day.after.length}, the number of job stops in that plan`);
    }
    const firstOpen = day.after.findLastIndex((s) => s.passed) + 1;
    if (target.position < firstOpen) throw new WorkflowError('Work has started on the stops up to that place');
    day.after.splice(target.position, 0, moving);
    day.receives = true;
    return days;
  }

  /** A plan's job stops in order, with their jobs. */
  private async stopsOf(tx: Tx, planId: string): Promise<OldStop[]> {
    const rows = await tx
      .select({
        id: routeStops.id,
        projectId: routeStops.projectId,
        plannedArrival: routeStops.plannedArrival,
        arrivedAt: routeStops.arrivedAt,
        jobId: jobs.id,
        phase: jobStatuses.phase,
      })
      .from(routeStops)
      .innerJoin(routeStopJobs, eq(routeStopJobs.routeStopId, routeStops.id))
      .innerJoin(jobs, eq(jobs.id, routeStopJobs.jobId))
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
      .where(and(eq(routeStops.dayPlanId, planId), eq(routeStops.type, 'JOB')))
      .orderBy(asc(routeStops.sequence), asc(routeStopJobs.sequence));
    const stops: OldStop[] = [];
    for (const r of rows) {
      let stop = stops.at(-1);
      if (stop?.routeStopId !== r.id) {
        stop = { routeStopId: r.id, projectId: r.projectId!, plannedArrival: r.plannedArrival, jobIds: [], passed: !!r.arrivedAt };
        stops.push(stop);
      }
      stop.jobIds.push(r.jobId);
      if (!MOVABLE.has(r.phase) && r.phase !== 'CANCELLED') stop.passed = true;
    }
    return stops;
  }

  /** Drives each day in its new order, leniently: times, driving, warehouse stops and loads. */
  private async simulate(tx: Tx, days: Day[], calendar: WorkCalendar) {
    const live = days.filter((d) => d.after.length > 0);
    if (live.length === 0) return;
    const jobIds = live.flatMap((d) => d.after.flatMap((g) => g.jobIds));
    const [jobRows, lines, vanRows, warehouseRows, warehouseStopMinutes] = await Promise.all([
      tx
        .select({
          id: jobs.id,
          projectId: jobs.projectId,
          deadline: jobs.deadline,
          estimatedMinutes: jobs.estimatedMinutes,
          location: projects.location,
          restriction: projects.planningRestriction,
        })
        .from(jobs)
        .innerJoin(projects, eq(projects.id, jobs.projectId))
        .where(inArray(jobs.id, jobIds)),
      tx
        .select({ jobId: jobItems.jobId, itemId: jobItems.itemId, direction: jobItems.direction, quantity: jobItems.quantity })
        .from(jobItems)
        .innerJoin(items, and(eq(items.id, jobItems.itemId), eq(items.kind, 'MATERIAL')))
        .where(inArray(jobItems.jobId, jobIds)),
      tx
        .select({ id: vans.id, home: vans.location, capacityLiters: vans.capacityLiters, maxPayloadKg: vans.maxPayloadKg, stockLocationId: stockLocations.id })
        .from(vans)
        .leftJoin(stockLocations, eq(stockLocations.vanId, vans.id))
        .where(inArray(vans.id, live.map((d) => d.vanId))),
      tx
        .select({ id: warehouses.id, location: warehouses.location })
        .from(warehouses)
        .where(eq(warehouses.active, true)),
      this.settings.get('warehouseStopMinutes', tx),
    ]);
    const stockLocationIds = vanRows.map((v) => v.stockLocationId).filter((id): id is string => !!id);
    const stock = stockLocationIds.length
      ? await tx
          .select({ locationId: stockLevels.locationId, itemId: stockLevels.itemId, quantity: stockLevels.quantity })
          .from(stockLevels)
          .innerJoin(items, and(eq(items.id, stockLevels.itemId), eq(items.kind, 'MATERIAL')))
          .where(and(inArray(stockLevels.locationId, stockLocationIds), gt(stockLevels.quantity, 0)))
      : [];
    const itemIds = [...new Set([...lines.map((l) => l.itemId), ...stock.map((s) => s.itemId)])];
    const sizes: Record<string, ItemSize> = {};
    if (itemIds.length > 0) {
      for (const i of await tx.select({ id: items.id, volumeLiters: items.volumeLiters, weightKg: items.weightKg }).from(items).where(inArray(items.id, itemIds))) {
        sizes[i.id] = { volumeLiters: i.volumeLiters, weightKg: i.weightKg };
      }
    }

    const points: LatLng[] = [];
    const pointIndex = new Map<string, number>();
    const point = (p: { x: number; y: number }) => {
      const k = `${p.x},${p.y}`;
      if (!pointIndex.has(k)) {
        pointIndex.set(k, points.length);
        points.push({ lat: p.y, lng: p.x });
      }
      return pointIndex.get(k)!;
    };
    const solverJobs = new Map<string, SolverJob>();
    for (const j of jobRows) {
      if (!j.location) throw new WorkflowError('A project in this plan has no location on the map');
      const quantities = (direction: 'OUT' | 'IN'): Quantities =>
        Object.fromEntries(lines.filter((l) => l.jobId === j.id && l.direction === direction).map((l) => [l.itemId, l.quantity]));
      const restriction = restrictionWindows(j.restriction);
      solverJobs.set(j.id, {
        id: j.id,
        projectId: j.projectId,
        point: point(j.location),
        deadline: j.deadline,
        weight: 1,
        serviceSeconds: j.estimatedMinutes * 60,
        ...(restriction && { restriction }),
        out: quantities('OUT'),
        in: quantities('IN'),
      });
    }
    const solverWarehouses = warehouseRows.filter((w) => w.location).map((w) => ({ id: w.id, point: point(w.location!) }));
    for (const v of vanRows) if (!v.home) throw new WorkflowError("This installer's van has no home base on the map");
    const homes = new Map(vanRows.map((v) => [v.id, point(v.home!)]));
    const matrix = await this.travel.matrix(points);

    for (const day of live) {
      const van = vanRows.find((v) => v.id === day.vanId)!;
      const availability = await this.schedules.availabilityOn(tx, day.installerId, day.date, calendar);
      if (availability.holiday) day.warnings.push({ code: 'HOLIDAY' });
      if (!availability.window) day.warnings.push({ code: 'NOT_WORKING' });
      if (availability.absent) day.warnings.push({ code: 'ABSENT' });
      const installer: SolverInstaller = {
        id: day.installerId,
        home: homes.get(van.id)!,
        capacityLiters: van.capacityLiters,
        maxPayloadKg: van.maxPayloadKg,
        stock: Object.fromEntries(stock.filter((s) => s.locationId === van.stockLocationId).map((s) => [s.itemId, s.quantity])),
        // A day they don't work is driven in the default hours.
        availability: { [day.date]: availability.window ?? availability.defaultWindow },
      };
      const order = day.after.flatMap((g) => g.jobIds);
      // Breaks keep their place after their stop, wherever that stop is now; one whose stop left the day goes too.
      day.breaks = day.breaks.filter((b) => b.afterStopId === null || day.after.some((g) => g.routeStopId === b.afterStopId));
      const breaks: DayBreak[] = day.breaks.map((b) => {
        const g = b.afterStopId === null ? -1 : day.after.findIndex((x) => x.routeStopId === b.afterStopId);
        return { id: b.id, beforeJob: day.after.slice(0, g + 1).reduce((n, x) => n + x.jobIds.length, 0), seconds: b.minutes * 60 };
      });
      day.sim = simulateDay(
        {
          days: [day.date],
          installers: [installer],
          warehouses: solverWarehouses,
          jobs: [...solverJobs.values()],
          items: sizes,
          durations: matrix.durations,
          distances: matrix.distances,
          costs: { lateDaySeconds: 0, unplannedSeconds: 0, warehouseStopSeconds: warehouseStopMinutes * 60 },
          limits: { timeMs: 0 },
        },
        solverJobs,
        installer,
        day.date,
        order,
        installer.stock,
        { lenient: true, breaks },
      )!;
      day.warnings.push(...day.sim.issues);
      for (const id of order) {
        const job = solverJobs.get(id)!;
        const daysLate = daysBetween(day.date, job.deadline);
        if (daysLate > 0) day.warnings.push({ code: 'DEADLINE', jobId: id, deadline: job.deadline, daysLate });
      }
    }
  }

  /**
   * What the planner is asked to confirm: the problems of the day the stop lands in (lateness
   * only for the jobs moved), and whether published plans change.
   */
  private warnings(days: Day[], moving: Group, sourcePlan: Day['plan'], byInstaller = false): PlanEditWarning[] {
    const warnings: PlanEditWarning[] = [];
    for (const day of days) {
      for (const w of day.warnings) {
        // A job outside its project's restriction is always asked about, on any day, unless it was accepted before.
        if (w.code === 'RESTRICTION' ? !this.newRestriction(day, w.jobId, moving) : !day.receives) continue;
        if (w.code === 'DEADLINE' && !moving.jobIds.includes(w.jobId)) continue;
        warnings.push({ ...w, installerId: day.installerId, date: day.date, dayPlanId: day.plan?.id ?? null });
      }
    }
    const published = days.filter((d) => this.statusAfter(d, sourcePlan) !== 'DRAFT');
    if (published.length > 0 && !byInstaller) {
      warnings.push({ code: 'PUBLISHED_PLAN', plans: published.map((d) => ({ installerId: d.installerId, date: d.date, dayPlanId: d.plan?.id ?? null })) });
    }
    return warnings;
  }

  /** A job that comes outside its project's restriction by this change: it moves, or it wasn't outside before. */
  private newRestriction(day: Day, jobId: string, moving: Group): boolean {
    if (moving.jobIds.includes(jobId)) return true;
    return !day.plan?.warnings.some((w) => w.code === 'RESTRICTION' && w.jobId === jobId);
  }

  /**
   * A new plan is published when the stop comes from a published plan (it stays communicated
   * work, its jobs stay planned), a draft otherwise.
   */
  private statusAfter(day: Day, sourcePlan: Day['plan']): PlanStatus {
    if (day.plan) return day.plan.status;
    return sourcePlan && sourcePlan.status !== 'DRAFT' ? 'PUBLISHED' : 'DRAFT';
  }

  private async save(tx: Tx, actor: Actor, edit: Edit, days: Day[], moving: Group, sourcePlan: Day['plan']) {
    const byInstaller = edit.byInstaller === true;
    const { timeZone } = await this.settings.workCalendar(tx);
    const now = new Date();

    // New plans for days that had none.
    for (const day of days) {
      if (day.plan || day.after.length === 0) continue;
      const status = this.statusAfter(day, sourcePlan);
      const [plan] = await tx.insert(dayPlans).values({ installerId: day.installerId, vanId: day.vanId, date: day.date, status }).returning();
      day.plan = { id: plan.id, status, vanId: plan.vanId, breaks: [], warnings: [] };
    }

    // Which existing stop each new job stop keeps (by its first job), so stops keep their ids.
    const stopOf = new Map<string, string>();
    for (const g of [moving, ...days.flatMap((d) => d.before)]) if (g.routeStopId) for (const id of g.jobIds) stopOf.set(id, g.routeStopId);
    const used = new Set<string>();
    const reuse = new Map<Day, (string | undefined)[]>();
    for (const day of days) {
      if (!day.sim) continue;
      reuse.set(
        day,
        day.sim.route.stops.map((s) => {
          const id = s.type === 'JOB' ? stopOf.get(s.jobIds[0]) : undefined;
          if (!id || used.has(id)) return undefined;
          used.add(id);
          return id;
        }),
      );
    }

    // Make room: the old stops step aside to negative sequences, the ones not kept go.
    const existing = days.flatMap((d) => (d.plan ? [d.plan.id] : []));
    await tx
      .update(routeStops)
      .set({ sequence: sql`-1 - ${routeStops.sequence}` })
      .where(inArray(routeStops.dayPlanId, existing));
    await tx
      .delete(routeStops)
      .where(and(inArray(routeStops.dayPlanId, existing), used.size > 0 ? notInArray(routeStops.id, [...used]) : undefined));

    const changes = new Map<Day, DayPlanChange[]>();
    for (const day of days) {
      const plan = day.plan!;
      if (!day.sim) continue;
      const ids = await writeRoute(tx, { dayPlanId: plan.id, date: day.date, timeZone, stops: day.sim.route.stops, reuse: reuse.get(day) });
      // The installer's own changes are not news to them.
      const published = plan.status !== 'DRAFT' && !byInstaller;
      await tx
        .update(dayPlans)
        .set({
          totalDriveSeconds: Math.round(day.sim.route.driveSeconds),
          totalDistanceMeters: Math.round(day.sim.route.distanceMeters),
          warnings: day.warnings,
          breaks: day.breaks,
          ...(published ? { changedAt: now } : {}),
        })
        .where(eq(dayPlans.id, plan.id));
      if (published) {
        const jobStops = day.sim.route.stops.flatMap((s, i) => (s.type === 'JOB' ? [{ id: ids[i], stop: s }] : []));
        changes.set(day, this.changesOf(day, jobStops, moving, timeZone));
      }
    }

    // Days left without job stops lose their plan.
    const removedPlanIds: string[] = [];
    for (const day of days) {
      if (day.after.length > 0 || !day.plan) continue;
      if (day.plan.status !== 'DRAFT' && !byInstaller) changes.set(day, this.changesOf(day, [], moving, timeZone));
      await tx.delete(dayPlans).where(eq(dayPlans.id, day.plan.id));
      removedPlanIds.push(day.plan.id);
    }

    // The moved jobs take on the state of the plan they are in now.
    const target = days.find((d) => d.receives);
    const toPlanned = target && target.plan!.status !== 'DRAFT';
    const statusId = await defaultJobStatusId(tx, toPlanned ? 'PLANNED' : 'REQUESTED');
    const phases = moving.jobIds.length
      ? await tx
          .select({ id: jobs.id, phase: jobStatuses.phase })
          .from(jobs)
          .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
          .where(inArray(jobs.id, moving.jobIds))
      : [];
    // The installer's own moves are made on their behalf: the transitions are the planner's.
    const changeStatus = (jobId: string) =>
      byInstaller ? this.jobStatus.moveIn(tx, actor, { jobId, toStatusId: statusId }) : this.jobStatus.changeStatusIn(tx, actor, { jobId, toStatusId: statusId });
    const sameDay = target && sourcePlan && days.find((d) => d.plan?.id === sourcePlan.id) === target;
    for (const job of phases) {
      if (job.phase === 'CANCELLED') continue;
      if (toPlanned) {
        // Assigned first: an installer only reaches jobs assigned to them.
        await tx.update(jobs).set({ assignedInstallerId: target.installerId, plannedDate: target.date }).where(eq(jobs.id, job.id));
        if (job.phase === 'REQUESTED') await changeStatus(job.id);
      } else {
        if (job.phase === 'PLANNED') await changeStatus(job.id);
        await tx
          .update(jobs)
          .set({ assignedInstallerId: null, plannedDate: null, ...(byInstaller && sourcePlan ? { returnedFromDate: days[0].date } : {}) })
          .where(eq(jobs.id, job.id));
      }
    }

    // What the installer took in or out of their day, for the planner to review.
    if (byInstaller && moving.jobIds.length > 0 && !sameDay) {
      const day = target ?? days[0];
      await tx.insert(planningChanges).values({
        kind: target ? 'TAKEN_FROM_BACKLOG' : 'REMOVED_BY_INSTALLER',
        installerId: day.installerId,
        date: day.date,
        dayPlanId: day.plan && !removedPlanIds.includes(day.plan.id) ? day.plan.id : null,
        projectId: moving.projectId,
        jobIds: moving.jobIds,
        createdById: actor.id,
      });
    }

    // What changed in published plans, for the installer.
    const events: DayPlanChanged[] = [];
    for (const [day, list] of changes) {
      if (list.length === 0) continue;
      const dayPlanId = removedPlanIds.includes(day.plan!.id) ? null : day.plan!.id;
      await tx.insert(dayPlanChanges).values(list.map((c) => ({ ...c, dayPlanId, installerId: day.installerId, date: day.date, changedById: actor.id })));
      events.push(new DayPlanChanged(dayPlanId, day.installerId, day.date, list, actor.id));
    }

    return { planIds: days.filter((d) => d.plan && !removedPlanIds.includes(d.plan.id)).map((d) => d.plan!.id), removedPlanIds, events };
  }

  /** Stops added, removed, or moved in time or order in a published day. */
  private changesOf(day: Day, after: { id: string; stop: { arrival: number; jobIds: string[]; projectId?: string } }[], moving: Group, timeZone: string): DayPlanChange[] {
    const changes: DayPlanChange[] = [];
    // As writeRoute stores it.
    const arrivalOf = (seconds: number) => zonedInstant(day.date, Math.round(seconds), timeZone);
    const movingHere = after.findIndex((s) => s.stop.jobIds.includes(moving.jobIds[0]));
    const movingBefore = day.before.findIndex((s) => s.routeStopId === moving.routeStopId);
    if (movingBefore >= 0 && movingHere < 0) {
      const old = day.before[movingBefore];
      changes.push({ kind: 'STOP_REMOVED', routeStopId: old.routeStopId, projectId: old.projectId, jobIds: old.jobIds, previousArrival: old.plannedArrival, plannedArrival: null, previousPosition: movingBefore, position: null });
    }
    if (movingHere >= 0 && movingBefore < 0) {
      const now = after[movingHere];
      changes.push({ kind: 'STOP_ADDED', routeStopId: now.id, projectId: moving.projectId, jobIds: now.stop.jobIds, previousArrival: null, plannedArrival: arrivalOf(now.stop.arrival), previousPosition: null, position: movingHere });
    }
    for (const [position, now] of after.entries()) {
      const previousPosition = day.before.findIndex((s) => s.routeStopId === now.id);
      if (previousPosition < 0) continue;
      const old = day.before[previousPosition];
      const plannedArrival = arrivalOf(now.stop.arrival);
      if (previousPosition === position && old.plannedArrival.getTime() === plannedArrival.getTime()) continue;
      changes.push({ kind: 'STOP_RESCHEDULED', routeStopId: now.id, projectId: old.projectId, jobIds: now.stop.jobIds, previousArrival: old.plannedArrival, plannedArrival, previousPosition, position });
    }
    return changes;
  }
}