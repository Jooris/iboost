import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, arrayContains, asc, eq, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { isImmoUser, type Actor } from '../auth/actor.js';
import { withLatLng } from '../common/geo.js';
import { contactsFor } from '../contacts/contacts.js';
import type { Database } from '../db/database.js';
import {
  advertisements,
  items,
  jobItems,
  jobPhotos,
  jobs,
  jobStatuses,
  jobStatusHistory,
  jobStatusTransitions,
  jobTypes,
  projects,
  urgencies,
  users,
} from '../db/schema.js';
import { seesPrices } from '../pricing/pricing.policy.js';
import { PricingService } from '../pricing/pricing.service.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import type { JobItemsInput, ListJobs } from './jobs.schemas.js';

const jobColumns = {
  id: jobs.id,
  projectId: jobs.projectId,
  advertisementId: jobs.advertisementId,
  typeId: jobs.typeId,
  effect: jobTypes.effect,
  statusId: jobs.statusId,
  phase: jobStatuses.phase,
  statusChangedAt: jobs.statusChangedAt,
  urgencyId: jobs.urgencyId,
  urgencyRank: urgencies.rank,
  deadline: jobs.deadline,
  dependsOnJobId: jobs.dependsOnJobId,
  estimatedMinutes: jobs.estimatedMinutes,
  description: jobs.description,
  assignedInstallerId: jobs.assignedInstallerId,
  plannedDate: jobs.plannedDate,
  returnedFromDate: jobs.returnedFromDate,
  /** The first day of a concept (draft) plan the job is in; null when it is in none. Jobs in a concept stay REQUESTED. */
  draftDate: sql<string | null>`(
    select min(dp.date)::text from route_stop_jobs rsj
    join route_stops rs on rs.id = rsj.route_stop_id
    join day_plans dp on dp.id = rs.day_plan_id
    where rsj.job_id = ${jobs.id} and dp.status = 'DRAFT'
  )`,
  /** The installer confirmed other material quantities than planned when finishing. */
  materialDeviates: sql<boolean>`exists(
    select 1 from job_items ji
    where ji.job_id = ${jobs.id} and ji.used_quantity is not null and ji.used_quantity <> ji.quantity
  )`,
  advertisementTypeId: advertisements.typeId,
  immoCompanyId: projects.immoCompanyId,
  address: {
    street: projects.street,
    houseNumber: projects.houseNumber,
    box: projects.box,
    postalCode: projects.postalCode,
    city: projects.city,
    country: projects.country,
  },
  location: projects.location,
  /** When the project allows work to be done (null: any time). */
  planningRestriction: projects.planningRestriction,
  createdAt: jobs.createdAt,
};

const present = withLatLng;

/** "First Last" of the joined user, or null. */
const personName = sql<string | null>`nullif(trim(concat(${users.firstName}, ' ', ${users.lastName})), '')`;

/** Reading jobs: the planner's list, a job's details, and what its next status can be. */
@Injectable()
export class JobsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly pricing: PricingService,
  ) {}

  /** By deadline, most urgent first on the same day. */
  async list(actor: Actor, f: ListJobs) {
    const after = f.cursor ? decodeCursor(f.cursor) : undefined;
    const rows = await this.base()
      .where(
        and(
          this.scope(actor),
          f.phases || !f.statusIds ? inArray(jobStatuses.phase, f.phases ?? ['REQUESTED', 'PLANNED', 'IN_PROGRESS']) : undefined,
          f.statusId ? eq(jobs.statusId, f.statusId) : undefined,
          f.statusIds ? inArray(jobs.statusId, f.statusIds) : undefined,
          f.projectId ? eq(jobs.projectId, f.projectId) : undefined,
          f.assignedInstallerId ? eq(jobs.assignedInstallerId, f.assignedInstallerId) : undefined,
          f.deadlineTo ? lte(jobs.deadline, f.deadlineTo) : undefined,
          after ? sql`(${jobs.deadline}, ${jobs.id}) > (${after.deadline}::date, ${after.id}::uuid)` : undefined,
        ),
      )
      .orderBy(asc(jobs.deadline), asc(jobs.id))
      .limit(f.limit + 1);
    const page = rows.slice(0, f.limit);
    const last = page[page.length - 1];
    return {
      items: page.map(present),
      nextCursor: rows.length > f.limit ? Buffer.from(`${last.deadline}|${last.id}`).toString('base64url') : null,
    };
  }

  /** The job with its materials, photos and status history. */
  async get(actor: Actor, id: string) {
    const [job] = await this.base().where(and(eq(jobs.id, id), this.scope(actor)));
    if (!job) throw new NotFoundException('Job not found');
    const [lines, photos, history, price] = await Promise.all([
      this.db
        .select({
          itemId: jobItems.itemId,
          sku: items.sku,
          name: items.name,
          kind: items.kind,
          unit: items.unit,
          direction: jobItems.direction,
          /** Planned; 0 for a material the installer added when finishing. */
          quantity: jobItems.quantity,
          /** Confirmed by the installer when finishing; null = not confirmed. */
          usedQuantity: jobItems.usedQuantity,
          isBillboard: items.isBillboard,
          pictureKey: items.pictureKey,
          updatedAt: items.updatedAt,
        })
        .from(jobItems)
        .innerJoin(items, eq(items.id, jobItems.itemId))
        .where(eq(jobItems.jobId, id)),
      this.db
        .select({
          id: jobPhotos.id,
          contentType: jobPhotos.contentType,
          takenAt: jobPhotos.takenAt,
          location: jobPhotos.location,
          uploadedById: jobPhotos.uploadedById,
          uploadedByName: personName,
          createdAt: jobPhotos.createdAt,
        })
        .from(jobPhotos)
        .leftJoin(users, eq(users.id, jobPhotos.uploadedById))
        .where(eq(jobPhotos.jobId, id))
        .orderBy(asc(jobPhotos.createdAt)),
      this.db
        .select({
          id: jobStatusHistory.id,
          jobId: jobStatusHistory.jobId,
          fromStatusId: jobStatusHistory.fromStatusId,
          toStatusId: jobStatusHistory.toStatusId,
          changedById: jobStatusHistory.changedById,
          /** Who made the step; null when the engine did (automatic, or a consequence of another change). */
          changedByName: personName,
          changedByRole: users.role,
          automatic: jobStatusHistory.automatic,
          comment: jobStatusHistory.comment,
          createdAt: jobStatusHistory.createdAt,
        })
        .from(jobStatusHistory)
        .leftJoin(users, eq(users.id, jobStatusHistory.changedById))
        .where(eq(jobStatusHistory.jobId, id))
        .orderBy(asc(jobStatusHistory.createdAt)),
      seesPrices(actor) ? this.pricing.priceJob(id) : null,
    ]);
    const contacts = await contactsFor(this.db, actor, { projectId: job.projectId, jobIds: [id], focus: 'job' });
    return {
      ...present(job),
      // A billboard's picture, so the installer sees which board it is.
      items: lines.map(({ isBillboard, pictureKey, updatedAt, ...l }) => ({
        ...l,
        isBillboard,
        pictureUrl: pictureKey ? `/api/billboards/${l.itemId}/picture?v=${updatedAt.getTime()}` : null,
      })),
      photos: photos.map((p) => ({ ...withLatLng(p), url: `/api/jobs/${id}/photos/${p.id}` })),
      history,
      /** What the job costs the immo company excl. VAT; null for installers. */
      price,
      /** Who this user can call about the job (see contactsFor). */
      contacts,
    };
  }

  /** The statuses this user may move the job to now, with what each requires. */
  async nextStatuses(actor: Actor, id: string) {
    const job = await this.get(actor, id);
    return this.db
      .select({
        toStatusId: jobStatusTransitions.toStatusId,
        requiresPhoto: jobStatusTransitions.requiresPhoto,
        requiresComment: jobStatusTransitions.requiresComment,
      })
      .from(jobStatusTransitions)
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobStatusTransitions.toStatusId))
      .where(
        and(
          eq(jobStatusTransitions.fromStatusId, job.statusId),
          arrayContains(jobStatusTransitions.allowedRoles, [actor.role]),
          eq(jobStatuses.active, true),
        ),
      )
      .orderBy(asc(jobStatuses.sortOrder));
  }

  /** Replaces what a job brings and brings back; only before the installer starts. */
  async replaceItems(actor: Actor, id: string, lines: JobItemsInput) {
    await this.db.transaction(async (tx) => {
      const [job] = await tx
        .select({ phase: jobStatuses.phase })
        .from(jobs)
        .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
        .where(eq(jobs.id, id))
        .for('update', { of: jobs });
      if (!job) throw new NotFoundException('Job not found');
      if (job.phase !== 'REQUESTED' && job.phase !== 'PLANNED') {
        throw new WorkflowError('Materials can only change before the work starts');
      }
      await tx.delete(jobItems).where(eq(jobItems.jobId, id));
      if (lines.length) await tx.insert(jobItems).values(lines.map((l) => ({ ...l, jobId: id })));
    });
    return this.get(actor, id);
  }

  private base() {
    return this.db
      .select(jobColumns)
      .from(jobs)
      .innerJoin(jobTypes, eq(jobTypes.id, jobs.typeId))
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
      .innerJoin(urgencies, eq(urgencies.id, jobs.urgencyId))
      .innerJoin(advertisements, eq(advertisements.id, jobs.advertisementId))
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .$dynamic();
  }

  private scope(actor: Actor): SQL | undefined {
    return jobScope(actor);
  }
}

/** The jobs an actor may see (on a query joining projects). Immo users: their company's. Installers: assigned to them. */
export function jobScope(actor: Actor): SQL | undefined {
  if (isImmoUser(actor)) return eq(projects.immoCompanyId, actor.immoCompanyId);
  if (actor.role === 'INSTALLER') return eq(jobs.assignedInstallerId, actor.id);
  return undefined;
}

function decodeCursor(cursor: string): { deadline: string; id: string } {
  const [deadline, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline ?? '') || !id) throw new BadRequestException('Invalid cursor');
  return { deadline, id };
}
