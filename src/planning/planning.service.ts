import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gt, gte, inArray, isNotNull, lte, ne, notInArray, sql } from 'drizzle-orm';
import type { LatLng } from '../common/geo.js';
import type { Database, Tx } from '../db/database.js';
import {
  absences,
  dayPlans,
  items,
  jobItems,
  jobs,
  jobStatuses,
  projects,
  routeStopJobs,
  routeStopLoads,
  routeStops,
  stockLevels,
  stockLocations,
  urgencies,
  users,
  vans,
  warehouses,
  workSchedules,
} from '../db/schema.js';
import { SettingsService } from '../settings/settings.service.js';
import { localDate, type WorkCalendar } from '../workflow/working-days.js';
import type { PlanningRun } from './planning.schemas.js';
import { solve } from './solver/solver.js';
import type { ItemSize, Quantities, SolverInput, SolverInstaller, SolverJob, SolverResult, TimeWindow } from './solver/types.js';
import { OsrmTravelTimes, TravelTimes } from './travel/travel-times.js';
import { addDays, datesBetween, isoWeekday, secondsOfDay, zonedInstant } from './zoned-time.js';

export type UnplannedJobReason = SolverResult['unplanned'][number]['reason'] | 'NO_LOCATION';

/** Phases in which a job no longer holds up the jobs that depend on it. */
const DEPENDENCY_SATISFIED = new Set(['IN_PROGRESS', 'WORK_DONE', 'ACCEPTED', 'INVOICED', 'CANCELLED']);

interface Loaded {
  input: SolverInput;
  vanOf: Map<string, string>;
  draftIds: string[];
  candidateIds: string[];
  unplanned: { jobId: string; reason: UnplannedJobReason }[];
  timeZone: string;
}

/**
 * Plans open jobs into draft day plans for a period. Each run replaces the drafts of the
 * installers and days it covers; published plans are kept, and their days are not planned.
 */
@Injectable()
export class PlanningService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly travel: TravelTimes,
  ) {}

  async run(input: PlanningRun) {
    const calendar = await this.settings.workCalendar();
    const now = new Date();
    if (input.from < localDate(now, calendar.timeZone)) throw new BadRequestException('Planning starts today at the earliest');

    return this.db.transaction(async (tx) => {
      // One run at a time: two runs would plan the same jobs.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('immoboost.planning'))`);
      const loaded = await this.load(tx, input, calendar, now);
      const result: SolverResult =
        loaded.input.jobs.length > 0 && loaded.input.installers.length > 0
          ? solve(loaded.input)
          : { routes: [], unplanned: loaded.input.jobs.map((j) => ({ jobId: j.id, reason: 'NO_TIME' as const })), cost: 0, iterations: 0 };
      const plans = await this.save(tx, loaded, result);
      return {
        from: input.from,
        to: input.to,
        travelTimes: this.travel instanceof OsrmTravelTimes ? 'ROAD' : 'STRAIGHT_LINE',
        plans,
        unplanned: [...loaded.unplanned, ...result.unplanned],
      };
    });
  }

  private async load(tx: Tx, run: PlanningRun, calendar: WorkCalendar, now: Date): Promise<Loaded> {
    const [dayStart, dayEnd, warehouseStopMinutes, timeLimit, lateDayMinutes, unplannedMinutes] = await Promise.all([
      this.settings.get('defaultWorkdayStart', tx),
      this.settings.get('defaultWorkdayEnd', tx),
      this.settings.get('warehouseStopMinutes', tx),
      this.settings.get('planningTimeLimitSeconds', tx),
      this.settings.get('planningLateDayCostMinutes', tx),
      this.settings.get('planningUnplannedCostMinutes', tx),
    ]);
    const days = datesBetween(run.from, run.to).filter((d) => !calendar.holidays.has(d));

    // Installers with a van that has a home base.
    const installerRows = await tx
      .select({
        id: users.id,
        vanId: vans.id,
        home: vans.location,
        capacityLiters: vans.capacityLiters,
        maxPayloadKg: vans.maxPayloadKg,
        stockLocationId: stockLocations.id,
      })
      .from(users)
      .innerJoin(vans, and(eq(vans.installerId, users.id), eq(vans.active, true)))
      .leftJoin(stockLocations, eq(stockLocations.vanId, vans.id))
      .where(and(eq(users.role, 'INSTALLER'), eq(users.active, true), isNotNull(vans.location), run.installerIds ? inArray(users.id, run.installerIds) : undefined));
    const missing = run.installerIds?.filter((id) => !installerRows.some((r) => r.id === id)) ?? [];
    if (missing.length > 0) throw new BadRequestException(`No active installer with a van and home base: ${missing.join(', ')}`);
    const installerIds = installerRows.map((r) => r.id);

    const [schedules, absent, busy, drafts] = installerIds.length
      ? await Promise.all([
          tx.select().from(workSchedules).where(inArray(workSchedules.installerId, installerIds)),
          tx
            .select()
            .from(absences)
            .where(and(inArray(absences.installerId, installerIds), lte(absences.startDate, run.to), gte(absences.endDate, run.from))),
          tx
            .select({ installerId: dayPlans.installerId, date: dayPlans.date })
            .from(dayPlans)
            .where(and(inArray(dayPlans.installerId, installerIds), gte(dayPlans.date, run.from), lte(dayPlans.date, run.to), ne(dayPlans.status, 'DRAFT'))),
          tx
            .select({ id: dayPlans.id })
            .from(dayPlans)
            .where(and(inArray(dayPlans.installerId, installerIds), gte(dayPlans.date, run.from), lte(dayPlans.date, run.to), eq(dayPlans.status, 'DRAFT'))),
        ])
      : [[], [], [], []];
    const draftIds = drafts.map((d) => d.id);

    const today = localDate(now, calendar.timeZone);
    const nowSeconds = Math.ceil((now.getTime() - zonedInstant(today, 0, calendar.timeZone).getTime()) / 1000);
    const availability = (installerId: string): Record<string, TimeWindow> => {
      const own = schedules.filter((s) => s.installerId === installerId);
      const result: Record<string, TimeWindow> = {};
      for (const date of days) {
        if (busy.some((b) => b.installerId === installerId && b.date === date)) continue;
        if (absent.some((a) => a.installerId === installerId && a.startDate <= date && date <= a.endDate)) continue;
        const weekday = isoWeekday(date);
        let window: TimeWindow | undefined;
        if (own.length > 0) {
          const periods = own.filter((s) => s.weekday === weekday);
          if (periods.length > 0) {
            window = {
              start: Math.min(...periods.map((p) => secondsOfDay(p.startTime))),
              end: Math.max(...periods.map((p) => secondsOfDay(p.endTime))),
            };
          }
        } else if (calendar.workingWeekdays.includes(weekday)) {
          window = { start: secondsOfDay(dayStart), end: secondsOfDay(dayEnd) };
        }
        if (window && date === today) window.start = Math.max(window.start, nowSeconds);
        if (window && window.start < window.end) result[date] = window;
      }
      return result;
    };

    // Open jobs, except those in drafts this run doesn't replace.
    const inOtherDrafts = tx
      .select({ jobId: routeStopJobs.jobId })
      .from(routeStopJobs)
      .innerJoin(routeStops, eq(routeStops.id, routeStopJobs.routeStopId))
      .innerJoin(dayPlans, eq(dayPlans.id, routeStops.dayPlanId))
      .where(and(eq(dayPlans.status, 'DRAFT'), draftIds.length > 0 ? notInArray(dayPlans.id, draftIds) : undefined));
    const jobRows = await tx
      .select({
        id: jobs.id,
        projectId: jobs.projectId,
        deadline: jobs.deadline,
        estimatedMinutes: jobs.estimatedMinutes,
        dependsOn: jobs.dependsOnJobId,
        rank: urgencies.rank,
        location: projects.location,
      })
      .from(jobs)
      .innerJoin(jobStatuses, and(eq(jobStatuses.id, jobs.statusId), eq(jobStatuses.phase, 'REQUESTED')))
      .innerJoin(urgencies, eq(urgencies.id, jobs.urgencyId))
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(notInArray(jobs.id, inOtherDrafts));
    const candidateIds = jobRows.map((j) => j.id);
    const unplanned: Loaded['unplanned'] = jobRows.filter((j) => !j.location).map((j) => ({ jobId: j.id, reason: 'NO_LOCATION' }));
    const plannable = jobRows.filter((j) => j.location);
    const plannableIds = new Set(plannable.map((j) => j.id));

    // Dependencies outside this run: done, or planned on a known day, or blocking.
    const outsideDeps = [...new Set(plannable.map((j) => j.dependsOn).filter((d): d is string => !!d && !plannableIds.has(d)))];
    const earliest = new Map<string, string | null>();
    if (outsideDeps.length > 0) {
      const deps = await tx
        .select({ id: jobs.id, phase: jobStatuses.phase, plannedDate: jobs.plannedDate })
        .from(jobs)
        .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
        .where(inArray(jobs.id, outsideDeps));
      const drafted = await tx
        .select({ jobId: routeStopJobs.jobId, planId: dayPlans.id, date: dayPlans.date })
        .from(routeStopJobs)
        .innerJoin(routeStops, eq(routeStops.id, routeStopJobs.routeStopId))
        .innerJoin(dayPlans, eq(dayPlans.id, routeStops.dayPlanId))
        .where(inArray(routeStopJobs.jobId, outsideDeps));
      for (const dep of deps) {
        const draftDate = drafted.find((d) => d.jobId === dep.id && !draftIds.includes(d.planId))?.date;
        if (DEPENDENCY_SATISFIED.has(dep.phase)) earliest.set(dep.id, run.from);
        else if (dep.phase === 'PLANNED' && dep.plannedDate) earliest.set(dep.id, addDays(dep.plannedDate, 1));
        else if (draftDate) earliest.set(dep.id, addDays(draftDate, 1));
        else earliest.set(dep.id, null); // waits for a job that isn't planned
      }
    }

    // Materials: what each job brings and brings back, and what is in the vans.
    const lines = plannable.length
      ? await tx
          .select({ jobId: jobItems.jobId, itemId: jobItems.itemId, direction: jobItems.direction, quantity: jobItems.quantity })
          .from(jobItems)
          .innerJoin(items, and(eq(items.id, jobItems.itemId), eq(items.kind, 'MATERIAL')))
          .where(inArray(jobItems.jobId, [...plannableIds]))
      : [];
    const vanLocations = installerRows.map((r) => r.stockLocationId).filter((id): id is string => !!id);
    const vanStock = vanLocations.length
      ? await tx
          .select({ locationId: stockLevels.locationId, itemId: stockLevels.itemId, quantity: stockLevels.quantity })
          .from(stockLevels)
          .innerJoin(items, and(eq(items.id, stockLevels.itemId), eq(items.kind, 'MATERIAL')))
          .where(and(inArray(stockLevels.locationId, vanLocations), gt(stockLevels.quantity, 0)))
      : [];
    const itemIds = [...new Set([...lines.map((l) => l.itemId), ...vanStock.map((s) => s.itemId)])];
    const sizes: Record<string, ItemSize> = {};
    if (itemIds.length) {
      for (const i of await tx
        .select({ id: items.id, volumeLiters: items.volumeLiters, weightKg: items.weightKg })
        .from(items)
        .where(inArray(items.id, itemIds))) {
        sizes[i.id] = { volumeLiters: i.volumeLiters, weightKg: i.weightKg };
      }
    }

    const warehouseRows = await tx
      .select({ id: warehouses.id, location: warehouses.location })
      .from(warehouses)
      .where(and(eq(warehouses.active, true), isNotNull(warehouses.location)));

    // Points: homes, warehouses and sites, each once.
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

    const installers: SolverInstaller[] = installerRows.map((r) => ({
      id: r.id,
      home: point(r.home!),
      capacityLiters: r.capacityLiters,
      maxPayloadKg: r.maxPayloadKg,
      stock: Object.fromEntries(vanStock.filter((s) => s.locationId === r.stockLocationId).map((s) => [s.itemId, s.quantity])),
      availability: availability(r.id),
    }));
    const solverJobs: SolverJob[] = [];
    for (const j of plannable) {
      const quantities = (direction: 'OUT' | 'IN'): Quantities =>
        Object.fromEntries(lines.filter((l) => l.jobId === j.id && l.direction === direction).map((l) => [l.itemId, l.quantity]));
      const job: SolverJob = {
        id: j.id,
        projectId: j.projectId,
        point: point(j.location!),
        deadline: j.deadline,
        weight: Math.max(1, j.rank + 1),
        serviceSeconds: j.estimatedMinutes * 60,
        out: quantities('OUT'),
        in: quantities('IN'),
      };
      if (j.dependsOn && plannableIds.has(j.dependsOn)) job.dependsOn = j.dependsOn;
      else if (j.dependsOn && earliest.has(j.dependsOn)) {
        const date = earliest.get(j.dependsOn);
        if (date === null) {
          unplanned.push({ jobId: j.id, reason: 'DEPENDENCY' });
          continue;
        }
        job.earliestDate = date;
      } else if (j.dependsOn) {
        // Its dependency is open but has no location: it can't be planned either.
        job.dependsOn = j.dependsOn;
      }
      solverJobs.push(job);
    }
    const solverWarehouses = warehouseRows.map((w) => ({ id: w.id, point: point(w.location!) }));

    const matrix = solverJobs.length && installers.length ? await this.travel.matrix(points) : { durations: [], distances: [] };
    return {
      input: {
        days,
        installers,
        warehouses: solverWarehouses,
        jobs: solverJobs,
        items: sizes,
        durations: matrix.durations,
        distances: matrix.distances,
        costs: {
          lateDaySeconds: lateDayMinutes * 60,
          unplannedSeconds: unplannedMinutes * 60,
          warehouseStopSeconds: warehouseStopMinutes * 60,
        },
        limits: { timeMs: timeLimit * 1000 },
      },
      vanOf: new Map(installerRows.map((r) => [r.id, r.vanId])),
      draftIds,
      candidateIds,
      unplanned,
      timeZone: calendar.timeZone,
    };
  }

  private async save(tx: Tx, loaded: Loaded, result: SolverResult) {
    if (loaded.draftIds.length > 0) await tx.delete(dayPlans).where(inArray(dayPlans.id, loaded.draftIds));
    // Open jobs left in a published plan (e.g. set back to requested by hand) are planned anew.
    if (loaded.candidateIds.length > 0) await tx.delete(routeStopJobs).where(inArray(routeStopJobs.jobId, loaded.candidateIds));

    const at = (date: string, seconds: number) => zonedInstant(date, Math.round(seconds), loaded.timeZone);
    const plans = [];
    for (const route of result.routes) {
      const [plan] = await tx
        .insert(dayPlans)
        .values({
          installerId: route.installerId,
          vanId: loaded.vanOf.get(route.installerId)!,
          date: route.date,
          status: 'DRAFT',
          totalDriveSeconds: Math.round(route.driveSeconds),
          totalDistanceMeters: Math.round(route.distanceMeters),
        })
        .returning({ id: dayPlans.id });
      for (const [sequence, stop] of route.stops.entries()) {
        const [row] = await tx
          .insert(routeStops)
          .values({
            dayPlanId: plan.id,
            sequence,
            type: stop.type,
            projectId: stop.projectId ?? null,
            warehouseId: stop.warehouseId ?? null,
            plannedArrival: at(route.date, stop.arrival),
            plannedDeparture: at(route.date, stop.departure),
            driveSecondsFromPrevious: Math.round(stop.driveSeconds),
            distanceMetersFromPrevious: Math.round(stop.distanceMeters),
          })
          .returning({ id: routeStops.id });
        if (stop.jobIds.length > 0) {
          await tx.insert(routeStopJobs).values(stop.jobIds.map((jobId, i) => ({ routeStopId: row.id, jobId, sequence: i })));
        }
        const loads = Object.entries(stop.loads);
        if (loads.length > 0) {
          await tx.insert(routeStopLoads).values(loads.map(([itemId, quantity]) => ({ routeStopId: row.id, itemId, quantity })));
        }
      }
      plans.push({
        id: plan.id,
        installerId: route.installerId,
        date: route.date,
        jobCount: route.jobIds.length,
        driveSeconds: Math.round(route.driveSeconds),
        distanceMeters: Math.round(route.distanceMeters),
      });
    }
    return plans;
  }
}
