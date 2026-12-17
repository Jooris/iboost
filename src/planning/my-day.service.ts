import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { and, asc, eq, gt, inArray, isNotNull, notExists, sql } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import { toLatLng, type LatLng } from '../common/geo.js';
import type { Database, Tx } from '../db/database.js';
import { dayPlans, jobs, jobStatuses, jobTypes, planningChanges, projects, routeStopJobs, routeStops, urgencies } from '../db/schema.js';
import { JobStatusService } from '../jobs/job-status.service.js';
import { defaultJobStatusId } from '../jobs/phase-defaults.js';
import { SettingsService } from '../settings/settings.service.js';
import { addWorkingDays, localDate } from '../workflow/working-days.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import { DayPlanClosed } from './day-plan-changed.event.js';
import { DayPlansService } from './day-plans.service.js';
import { PlanEditsService } from './plan-edits.service.js';
import { allowsDate, restrictionWindows } from './solver/restriction.js';
import type { AddBreak, CloseDay, OwnDayMove } from './planning.schemas.js';
import { addDays } from './zoned-time.js';

/** How many suggestions "pull new work" shows. */
const SUGGESTIONS = 8;
/** One step of priority (urgency rank, or a deadline that is due) weighs as much as this many km out of the way. */
const KM_PER_PRIORITY = 5;

type PlanRow = typeof dayPlans.$inferSelect;

/** Straight-line distance in km. */
export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * Where a new visit at `p` adds the least driving to a route of visits (straight lines, from and
 * back to home), not before `first`. Returns the 0-based place among the visits.
 */
export function bestPosition(home: LatLng | null, visits: (LatLng | null)[], p: LatLng, first: number): number {
  let best = visits.length;
  let bestCost = Infinity;
  const d = (a: LatLng | null, b: LatLng | null) => (a && b ? distanceKm(a, b) : 0);
  for (let i = first; i <= visits.length; i++) {
    const prev = i === 0 ? home : visits[i - 1];
    const next = i === visits.length ? home : visits[i];
    const cost = d(prev, p) + d(p, next) - d(prev, next);
    if (cost < bestCost - 1e-9) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}

/**
 * The installer's own working day ("My day"): take work from the backlog (suggested by priority
 * and how close it is to the day's route), change the order, take a stop out, add a break, and
 * close the day, which sends open work back to be planned. The office may do the same on any
 * plan. Changes go through PlanEditsService, so times, driving and loads are recalculated.
 */
@Injectable()
export class MyDayService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly dayPlans: DayPlansService,
    private readonly edits: PlanEditsService,
    private readonly jobStatus: JobStatusService,
    private readonly settings: SettingsService,
    private readonly events: EventEmitter2,
  ) {}

  /** Open work near the day's route, the most urgent and closest first, each with the best place for it. */
  async suggestions(actor: Actor, planId: string) {
    const plan = await this.dayPlans.get(actor, planId);
    const visits = plan.stops.filter((s) => s.type === 'JOB');
    const points = [plan.home, ...visits.map((s) => s.project?.location ?? null)].filter((p): p is LatLng => !!p);
    const first = visits.reduce((n, s, i) => (s.jobs.some((j) => j.phase !== 'PLANNED' && j.phase !== 'REQUESTED') ? i + 1 : n), 0);

    const rows = await this.db
      .select({
        id: jobs.id,
        typeId: jobs.typeId,
        typeLabel: jobTypes.label,
        effect: jobTypes.effect,
        deadline: jobs.deadline,
        estimatedMinutes: jobs.estimatedMinutes,
        description: jobs.description,
        urgencyId: jobs.urgencyId,
        urgencyRank: urgencies.rank,
        returnedFromDate: jobs.returnedFromDate,
        projectId: jobs.projectId,
        street: projects.street,
        houseNumber: projects.houseNumber,
        box: projects.box,
        postalCode: projects.postalCode,
        city: projects.city,
        location: projects.location,
        planningRestriction: projects.planningRestriction,
      })
      .from(jobs)
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
      .innerJoin(jobTypes, eq(jobTypes.id, jobs.typeId))
      .innerJoin(urgencies, eq(urgencies.id, jobs.urgencyId))
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(
        and(
          eq(jobStatuses.phase, 'REQUESTED'),
          isNotNull(projects.location),
          notExists(this.db.select({ one: sql`1` }).from(routeStopJobs).where(eq(routeStopJobs.jobId, jobs.id))),
        ),
      )
      .orderBy(asc(jobs.deadline));

    const byProject = new Map<string, typeof rows>();
    // Projects that don't allow work on this day aren't offered: an installer can't go against that.
    for (const r of rows.filter((r) => allowsDate(restrictionWindows(r.planningRestriction), plan.date))) byProject.set(r.projectId, [...(byProject.get(r.projectId) ?? []), r]);
    const soon = addDays(plan.date, 1);
    const suggestions = [...byProject.values()].map((group) => {
      const at = toLatLng(group[0].location)!;
      const km = points.length ? Math.min(...points.map((p) => distanceKm(p, at))) : 0;
      const deadline = group.reduce((d, j) => (j.deadline < d ? j.deadline : d), group[0].deadline);
      const rank = Math.max(...group.map((j) => j.urgencyRank));
      const priority = rank + (deadline <= plan.date ? 2 : deadline <= soon ? 1 : 0);
      const { street, houseNumber, box, postalCode, city } = group[0];
      return {
        projectId: group[0].projectId,
        address: { street, houseNumber, box, postalCode, city },
        location: at,
        planningRestriction: group[0].planningRestriction,
        distanceKm: Math.round(km * 10) / 10,
        deadline,
        urgencyRank: rank,
        estimatedMinutes: group.reduce((n, j) => n + j.estimatedMinutes, 0),
        /** Where it would fit best in the day (0-based among the visits). */
        position: bestPosition(plan.home ?? null, visits.map((s) => s.project?.location ?? null), at, first),
        jobs: group.map(({ id, typeId, typeLabel, effect, deadline, estimatedMinutes, description, urgencyId, returnedFromDate }) => ({
          id,
          typeId,
          typeLabel,
          effect,
          deadline,
          estimatedMinutes,
          description,
          urgencyId,
          returnedFromDate,
        })),
        score: km - priority * KM_PER_PRIORITY,
      };
    });
    return suggestions
      .sort((a, b) => a.score - b.score || a.deadline.localeCompare(b.deadline))
      .slice(0, SUGGESTIONS)
      .map(({ score: _score, ...s }) => s);
  }

  /** Moves a stop within the day, or takes open work (one project) into it; at the best place when none is given. */
  async move(actor: Actor, planId: string, input: OwnDayMove) {
    const plan = await this.editable(actor, planId);
    let position = input.position;
    if (position === undefined) {
      if (!('jobIds' in input)) throw new BadRequestException('A position is needed to move a stop');
      position = await this.bestPositionFor(actor, plan, input.jobIds);
    }
    const source = 'routeStopId' in input ? { routeStopId: await this.ownStop(plan, input.routeStopId) } : { jobIds: [...new Set(input.jobIds)] };
    return actor.role === 'INSTALLER'
      ? this.edits.moveInOwnDay(actor, plan, source, position, input.force ?? false)
      : this.edits.move(actor, { ...source, toInstallerId: plan.installerId, toDate: plan.date, position, force: input.force });
  }

  /** Takes a stop out of the day: its jobs are to be planned again (shown as returned). */
  async unplan(actor: Actor, planId: string, routeStopId: string) {
    const plan = await this.editable(actor, planId);
    await this.ownStop(plan, routeStopId);
    return actor.role === 'INSTALLER' ? this.edits.unplanFromOwnDay(actor, routeStopId) : this.edits.unplan(actor, routeStopId, true);
  }

  /** A break after a stop (or at the start of the day); the times after it move up. */
  async addBreak(actor: Actor, planId: string, input: AddBreak) {
    const plan = await this.editable(actor, planId);
    if (input.afterStopId) await this.ownStop(plan, input.afterStopId);
    const breaks = [...plan.breaks, { id: randomUUID(), afterStopId: input.afterStopId ?? null, minutes: input.minutes }];
    return this.edits.setBreaks(actor, plan.id, breaks, actor.role === 'INSTALLER');
  }

  async removeBreak(actor: Actor, planId: string, breakId: string) {
    const plan = await this.editable(actor, planId);
    if (!plan.breaks.some((b) => b.id === breakId)) throw new NotFoundException('Break not found');
    return this.edits.setBreaks(actor, plan.id, plan.breaks.filter((b) => b.id !== breakId), actor.role === 'INSTALLER');
  }

  /**
   * The installer closes their working day. Work not done (planned or still in progress) goes
   * back to be planned, marked as returned from this day, and is listed for the planner, who is
   * told to review the installer's next day plan.
   */
  async close(actor: Actor, planId: string, input: CloseDay) {
    // A day forgotten yesterday can still be closed.
    const plan = await this.editable(actor, planId, true);
    const { timeZone } = await this.settings.workCalendar();
    if (actor.role === 'INSTALLER' && plan.date > localDate(new Date(), timeZone)) throw new WorkflowError('A day can be closed from that day on');
    const { returnedJobIds, reviewDate } = await this.closeAs(actor, plan.id, input.note?.trim() || null);
    return { ...(await this.dayPlans.get(actor, plan.id)), returnedJobIds, reviewDate };
  }

  /**
   * Closes a published day as `actor`, or as the nightly job (null) when the installer didn't:
   * work not done goes back to be planned. No checks on who may; close() makes those.
   */
  async closeAs(actor: Actor | null, planId: string, note: string | null): Promise<{ installerId: string; date: string; returnedJobIds: string[]; reviewDate: string }> {
    const { plan, openJobIds } = await this.db.transaction(async (tx) => {
      const [plan] = await tx.select().from(dayPlans).where(eq(dayPlans.id, planId)).for('update');
      if (!plan) throw new NotFoundException('Day plan not found');
      if (plan.status === 'DONE' || plan.status === 'DRAFT') throw new WorkflowError('Only a published day can be closed');
      const planJobs = await tx
        .select({ id: jobs.id, phase: jobStatuses.phase, routeStopId: routeStops.id, projectId: routeStops.projectId })
        .from(routeStopJobs)
        .innerJoin(routeStops, eq(routeStops.id, routeStopJobs.routeStopId))
        .innerJoin(jobs, eq(jobs.id, routeStopJobs.jobId))
        .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
        .where(eq(routeStops.dayPlanId, plan.id))
        .orderBy(asc(routeStops.sequence), asc(routeStopJobs.sequence));
      const open = planJobs.filter((j) => j.phase === 'PLANNED' || j.phase === 'IN_PROGRESS');
      if (open.length > 0) {
        const requested = await defaultJobStatusId(tx, 'REQUESTED');
        for (const job of open) {
          await this.jobStatus.moveIn(tx, actor, { jobId: job.id, toStatusId: requested, comment: note ?? undefined });
          await tx.update(jobs).set({ assignedInstallerId: null, plannedDate: null, returnedFromDate: plan.date }).where(eq(jobs.id, job.id));
        }
        await tx.delete(routeStopJobs).where(inArray(routeStopJobs.jobId, open.map((j) => j.id)));
        // Visits left without work go from the route.
        const emptied = [...new Set(open.map((j) => j.routeStopId))].filter((id) => !planJobs.some((j) => j.routeStopId === id && !open.includes(j)));
        if (emptied.length) await tx.delete(routeStops).where(inArray(routeStops.id, emptied));
        const groups = new Map<string, typeof open>();
        for (const j of open) groups.set(j.routeStopId, [...(groups.get(j.routeStopId) ?? []), j]);
        await tx.insert(planningChanges).values(
          [...groups.values()].map((g) => ({
            kind: 'NOT_COMPLETED' as const,
            installerId: plan.installerId,
            date: plan.date,
            dayPlanId: plan.id,
            projectId: g[0].projectId,
            jobIds: g.map((j) => j.id),
            note,
            createdById: actor?.id ?? null,
          })),
        );
      }
      await tx
        .update(dayPlans)
        .set({ status: 'DONE', closedAt: sql`now()`, closedById: actor?.id ?? null })
        .where(eq(dayPlans.id, plan.id));
      return { plan, openJobIds: open.map((j) => j.id) };
    });

    const reviewDate = await this.reviewDateAfter(plan.installerId, plan.date);
    this.events.emit(DayPlanClosed.event, new DayPlanClosed(plan.id, plan.installerId, plan.date, openJobIds, reviewDate, actor?.id ?? null));
    return { installerId: plan.installerId, date: plan.date, returnedJobIds: openJobIds, reviewDate };
  }

  /** The installer's next day plan after `date`, or else their next working day: the plan to review. */
  async reviewDateAfter(installerId: string, date: string, db: Database | Tx = this.db): Promise<string> {
    const [next] = await db
      .select({ date: dayPlans.date })
      .from(dayPlans)
      .where(and(eq(dayPlans.installerId, installerId), gt(dayPlans.date, date)))
      .orderBy(asc(dayPlans.date))
      .limit(1);
    return next?.date ?? addWorkingDays(date, 1, await this.settings.workCalendar());
  }

  /**
   * The plan, if this user may change it here: the installer only their own published day,
   * from today on; the office any plan that is not done.
   */
  private async editable(actor: Actor, planId: string, pastToo = false): Promise<PlanRow> {
    const [plan] = await this.db.select().from(dayPlans).where(eq(dayPlans.id, planId));
    if (!plan || (actor.role === 'INSTALLER' && (plan.installerId !== actor.id || plan.status === 'DRAFT'))) {
      throw new NotFoundException('Day plan not found');
    }
    if (plan.status === 'DONE') throw new WorkflowError('This day is closed');
    const { timeZone } = await this.settings.workCalendar();
    if (!pastToo && plan.date < localDate(new Date(), timeZone)) throw new WorkflowError('This day is over');
    return plan;
  }

  /** The stop, if it is a visit of this plan. */
  private async ownStop(plan: PlanRow, routeStopId: string): Promise<string> {
    const [stop] = await this.db
      .select({ id: routeStops.id })
      .from(routeStops)
      .where(and(eq(routeStops.id, routeStopId), eq(routeStops.dayPlanId, plan.id), eq(routeStops.type, 'JOB')));
    if (!stop) throw new NotFoundException('Stop not found');
    return stop.id;
  }

  private async bestPositionFor(actor: Actor, plan: PlanRow, jobIds: string[]): Promise<number> {
    const [job] = await this.db
      .select({ location: projects.location })
      .from(jobs)
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(eq(jobs.id, jobIds[0]));
    if (!job) throw new NotFoundException('Job not found');
    const full = await this.dayPlans.get(actor, plan.id);
    const visits = full.stops.filter((s) => s.type === 'JOB');
    const first = visits.reduce((n, s, i) => (s.jobs.some((j) => j.phase !== 'PLANNED' && j.phase !== 'REQUESTED') ? i + 1 : n), 0);
    const at = toLatLng(job.location);
    return at ? bestPosition(full.home ?? null, visits.map((s) => s.project?.location ?? null), at, first) : visits.length;
  }
}
