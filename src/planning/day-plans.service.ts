import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { and, asc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import { toLatLng } from '../common/geo.js';
import type { Database, Tx } from '../db/database.js';
import {
  dayPlanChanges,
  dayPlans,
  immoCompanies,
  items,
  jobs,
  jobStatuses,
  jobTypes,
  projects,
  routeStopJobs,
  routeStopLoads,
  routeStops,
  users,
  vans,
  warehouses,
} from '../db/schema.js';
import { JobStatusService } from '../jobs/job-status.service.js';
import { defaultJobStatusId } from '../jobs/phase-defaults.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import { DayPlanPublished } from './day-plan-changed.event.js';
import type { ListDayPlans } from './planning.schemas.js';
import { netChanges } from './unseen-changes.js';

/**
 * Day plans: drafts made by the planner, published to the installer. Publishing moves the
 * jobs to the planned status (through the configured transitions) and assigns them.
 */
@Injectable()
export class DayPlansService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly jobStatus: JobStatusService,
    private readonly events: EventEmitter2,
  ) {}

  list(actor: Actor, query: ListDayPlans) {
    const own = actor.role === 'INSTALLER';
    return this.load(
      this.db,
      and(
        gte(dayPlans.date, query.from),
        lte(dayPlans.date, query.to),
        own ? eq(dayPlans.installerId, actor.id) : query.installerId ? eq(dayPlans.installerId, query.installerId) : undefined,
        own ? ne(dayPlans.status, 'DRAFT') : undefined,
        query.status ? eq(dayPlans.status, query.status) : undefined,
      ),
    );
  }

  async get(actor: Actor, id: string, db: Database | Tx = this.db) {
    const [plan] = await this.load(db, eq(dayPlans.id, id));
    if (!plan || (actor.role === 'INSTALLER' && (plan.installerId !== actor.id || plan.status === 'DRAFT'))) {
      throw new NotFoundException('Day plan not found');
    }
    return plan;
  }

  /** Plans by id, as list() gives them (for the planner). */
  byIds(ids: string[]) {
    return ids.length > 0 ? this.load(this.db, inArray(dayPlans.id, ids)) : Promise.resolve([]);
  }

  /** Sends the plan to the installer. Jobs that were cancelled or changed meanwhile are left out. */
  async publish(actor: Actor, id: string) {
    await this.publishAs(actor, id);
    return this.get(actor, id);
  }

  /**
   * Publishes a draft as `actor`, or as the nightly job (null). Returns how many jobs it sends
   * to the installer.
   */
  async publishAs(actor: Actor | null, id: string): Promise<{ installerId: string; date: string; jobs: number }> {
    const { plan, published } = await this.db.transaction(async (tx) => {
      const plan = await this.lock(tx, id, 'DRAFT', 'Only a draft can be published');
      const planned = await defaultJobStatusId(tx, 'PLANNED');
      let published = 0;
      for (const job of await this.jobsOf(tx, id)) {
        if (job.phase !== 'REQUESTED') {
          await tx.delete(routeStopJobs).where(and(eq(routeStopJobs.jobId, job.id), eq(routeStopJobs.routeStopId, job.routeStopId)));
          continue;
        }
        await this.jobStatus.changeStatusIn(tx, actor, { jobId: job.id, toStatusId: planned });
        await tx.update(jobs).set({ assignedInstallerId: plan.installerId, plannedDate: plan.date }).where(eq(jobs.id, job.id));
        published++;
      }
      await tx.update(dayPlans).set({ status: 'PUBLISHED' }).where(eq(dayPlans.id, id));
      return { plan, published };
    });
    this.events.emit(DayPlanPublished.event, new DayPlanPublished(id, plan.installerId, plan.date, actor?.id ?? null));
    return { installerId: plan.installerId, date: plan.date, jobs: published };
  }

  /** Takes a published plan back to draft, before any of its work has started. */
  async unpublish(actor: Actor, id: string) {
    await this.db.transaction(async (tx) => {
      await this.lock(tx, id, 'PUBLISHED', 'Only a published plan can be taken back');
      const planJobs = await this.jobsOf(tx, id);
      if (planJobs.some((j) => j.phase !== 'PLANNED' && j.phase !== 'REQUESTED' && j.phase !== 'CANCELLED')) {
        throw new WorkflowError('Work on this plan has started');
      }
      const requested = await defaultJobStatusId(tx, 'REQUESTED');
      for (const job of planJobs.filter((j) => j.phase === 'PLANNED')) {
        await this.jobStatus.changeStatusIn(tx, actor, { jobId: job.id, toStatusId: requested });
        await tx.update(jobs).set({ assignedInstallerId: null, plannedDate: null }).where(eq(jobs.id, job.id));
      }
      await tx.update(dayPlans).set({ status: 'DRAFT' }).where(eq(dayPlans.id, id));
    });
    return this.get(actor, id);
  }

  /**
   * The installer confirms they saw their plan as it is now: the changes made so far are no
   * longer flagged. Only their own published plan; anyone else's is "not found".
   */
  async markSeen(actor: Actor, id: string) {
    const [plan] = await this.db
      .update(dayPlans)
      .set({ installerSeenAt: sql`now()` })
      .where(and(eq(dayPlans.id, id), eq(dayPlans.installerId, actor.id), ne(dayPlans.status, 'DRAFT')))
      .returning({ id: dayPlans.id });
    if (!plan) throw new NotFoundException('Day plan not found');
    return this.get(actor, id);
  }

  async remove(id: string) {
    await this.db.transaction(async (tx) => {
      await this.lock(tx, id, 'DRAFT', 'Only a draft can be discarded; take the plan back first');
      await tx.delete(dayPlans).where(eq(dayPlans.id, id));
    });
  }

  private async lock(tx: Tx, id: string, status: 'DRAFT' | 'PUBLISHED', message: string) {
    const [plan] = await tx.select().from(dayPlans).where(eq(dayPlans.id, id)).for('update');
    if (!plan) throw new NotFoundException('Day plan not found');
    if (plan.status !== status) throw new WorkflowError(message);
    return plan;
  }

  private jobsOf(tx: Tx, planId: string) {
    return tx
      .select({ id: jobs.id, phase: jobStatuses.phase, routeStopId: routeStops.id })
      .from(routeStopJobs)
      .innerJoin(routeStops, eq(routeStops.id, routeStopJobs.routeStopId))
      .innerJoin(jobs, eq(jobs.id, routeStopJobs.jobId))
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
      .where(eq(routeStops.dayPlanId, planId))
      .orderBy(asc(routeStops.sequence), asc(routeStopJobs.sequence));
  }

  /** Plans with their stops, the jobs at each stop and what to load or unload. */
  private async load(db: Database | Tx, where: ReturnType<typeof and>) {
    const plans = await db
      .select({
        id: dayPlans.id,
        date: dayPlans.date,
        status: dayPlans.status,
        installerId: dayPlans.installerId,
        installerName: users.firstName,
        installerLastName: users.lastName,
        vanId: dayPlans.vanId,
        licensePlate: vans.licensePlate,
        homeLocation: vans.location,
        totalDriveSeconds: dayPlans.totalDriveSeconds,
        totalDistanceMeters: dayPlans.totalDistanceMeters,
        warnings: dayPlans.warnings,
        changedAt: dayPlans.changedAt,
        installerSeenAt: dayPlans.installerSeenAt,
        breaks: dayPlans.breaks,
        closedAt: dayPlans.closedAt,
      })
      .from(dayPlans)
      .innerJoin(users, eq(users.id, dayPlans.installerId))
      .innerJoin(vans, eq(vans.id, dayPlans.vanId))
      .where(where)
      .orderBy(asc(dayPlans.date), asc(users.firstName));
    if (plans.length === 0) return [];
    const planIds = plans.map((p) => p.id);

    const stops = await db
      .select({
        id: routeStops.id,
        dayPlanId: routeStops.dayPlanId,
        sequence: routeStops.sequence,
        type: routeStops.type,
        plannedArrival: routeStops.plannedArrival,
        plannedDeparture: routeStops.plannedDeparture,
        driveSecondsFromPrevious: routeStops.driveSecondsFromPrevious,
        distanceMetersFromPrevious: routeStops.distanceMetersFromPrevious,
        projectId: routeStops.projectId,
        street: projects.street,
        houseNumber: projects.houseNumber,
        box: projects.box,
        postalCode: projects.postalCode,
        city: projects.city,
        location: projects.location,
        accessNotes: projects.accessNotes,
        planningRestriction: projects.planningRestriction,
        immoCompany: immoCompanies.name,
        warehouseId: routeStops.warehouseId,
        breakId: routeStops.breakId,
        warehouseName: warehouses.name,
        warehouseLocation: warehouses.location,
      })
      .from(routeStops)
      .leftJoin(projects, eq(projects.id, routeStops.projectId))
      .leftJoin(immoCompanies, eq(immoCompanies.id, projects.immoCompanyId))
      .leftJoin(warehouses, eq(warehouses.id, routeStops.warehouseId))
      .where(inArray(routeStops.dayPlanId, planIds))
      .orderBy(asc(routeStops.sequence));
    const stopIds = stops.map((s) => s.id);
    const [stopJobs, loads] = stopIds.length
      ? await Promise.all([
          db
            .select({
              routeStopId: routeStopJobs.routeStopId,
              id: jobs.id,
              typeId: jobs.typeId,
              typeCode: jobTypes.code,
              typeLabel: jobTypes.label,
              statusId: jobs.statusId,
              statusCode: jobStatuses.code,
              statusLabel: jobStatuses.label,
              phase: jobStatuses.phase,
              deadline: jobs.deadline,
              estimatedMinutes: jobs.estimatedMinutes,
              description: jobs.description,
              advertisementId: jobs.advertisementId,
            })
            .from(routeStopJobs)
            .innerJoin(jobs, eq(jobs.id, routeStopJobs.jobId))
            .innerJoin(jobTypes, eq(jobTypes.id, jobs.typeId))
            .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
            .where(inArray(routeStopJobs.routeStopId, stopIds))
            .orderBy(asc(routeStopJobs.sequence)),
          db
            .select({ routeStopId: routeStopLoads.routeStopId, itemId: items.id, sku: items.sku, name: items.name, unit: items.unit, quantity: routeStopLoads.quantity })
            .from(routeStopLoads)
            .innerJoin(items, eq(items.id, routeStopLoads.itemId))
            .where(inArray(routeStopLoads.routeStopId, stopIds))
            .orderBy(asc(items.sku)),
        ])
      : [[], []];

    // Changes to published plans the installer hasn't confirmed seeing yet (all of them if never seen).
    const changes = await db
      .select({
        dayPlanId: dayPlanChanges.dayPlanId,
        kind: dayPlanChanges.kind,
        routeStopId: dayPlanChanges.routeStopId,
        projectId: dayPlanChanges.projectId,
        jobIds: dayPlanChanges.jobIds,
        previousArrival: dayPlanChanges.previousArrival,
        plannedArrival: dayPlanChanges.plannedArrival,
        previousPosition: dayPlanChanges.previousPosition,
        position: dayPlanChanges.position,
        createdAt: dayPlanChanges.createdAt,
        street: projects.street,
        houseNumber: projects.houseNumber,
        box: projects.box,
        postalCode: projects.postalCode,
        city: projects.city,
      })
      .from(dayPlanChanges)
      .innerJoin(dayPlans, eq(dayPlans.id, dayPlanChanges.dayPlanId))
      .leftJoin(projects, eq(projects.id, dayPlanChanges.projectId))
      .where(
        and(
          inArray(dayPlanChanges.dayPlanId, planIds),
          sql`${dayPlanChanges.createdAt} > coalesce(${dayPlans.installerSeenAt}, '-infinity'::timestamptz)`,
        ),
      );
    const unseenOf = (planId: string) =>
      netChanges(changes.filter((c) => c.dayPlanId === planId)).map((c) => {
        const { dayPlanId: _plan, createdAt, street, houseNumber, box, postalCode, city, ...change } = c;
        return { ...change, changedAt: createdAt, project: street === null ? null : { street, houseNumber, box, postalCode, city } };
      });

    return plans.map(({ installerName, installerLastName, homeLocation, ...plan }) => ({
      ...plan,
      installerName: `${installerName} ${installerLastName}`,
      /** The van's home base, where the day starts and ends (the START and END stops). */
      home: toLatLng(homeLocation),
      /** Stops added, removed or moved since the installer last confirmed seeing the plan. */
      unseenChanges: unseenOf(plan.id),
      stops: stops
        .filter((s) => s.dayPlanId === plan.id)
        .map(({ dayPlanId: _plan, location, warehouseLocation, street, houseNumber, box, postalCode, city, accessNotes, planningRestriction, immoCompany, warehouseName, ...stop }) => ({
          ...stop,
          project: stop.projectId ? { street, houseNumber, box, postalCode, city, accessNotes, planningRestriction, immoCompany, location: toLatLng(location) } : null,
          warehouse: stop.warehouseId ? { name: warehouseName, location: toLatLng(warehouseLocation) } : null,
          jobs: stopJobs.filter((j) => j.routeStopId === stop.id).map(({ routeStopId: _stop, ...job }) => job),
          loads: loads.filter((l) => l.routeStopId === stop.id).map(({ routeStopId: _stop, ...load }) => load),
        })),
    }));
  }
}
