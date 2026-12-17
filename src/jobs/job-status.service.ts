import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import type { Database, Tx } from '../db/database.js';
import {
  items,
  jobItems,
  jobPhotos,
  jobs,
  jobStatuses,
  jobStatusHistory,
  jobStatusTransitions,
  jobTypes,
  projects,
} from '../db/schema.js';
import { planJobPhaseChange } from '../workflow/project-workflow.js';
import { checkTransition } from '../workflow/transitions.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import { StockService } from '../stock/stock.service.js';
import type { UsedItemsInput } from './jobs.schemas.js';
import { loadProjectState } from './project-state.js';
import { WorkflowApplier } from './workflow-applier.js';

export interface StatusChange {
  jobId: string;
  toStatusId: string;
  comment?: string;
  /** Refuse the change if the job is no longer in this status (someone else was quicker). */
  expectedFromStatusId?: string;
  /** Finishing the work only: the materials really used and brought back; the plan counts when absent. */
  usedItems?: UsedItemsInput;
}

export interface StatusChangeResult {
  jobId: string;
  fromStatusId: string;
  toStatusId: string;
}

/** Moves jobs between statuses and applies the consequences to the advertisement and project. */
@Injectable()
export class JobStatusService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly workflow: WorkflowApplier,
    private readonly stock: StockService,
  ) {}

  /** A person changes a job's status: checked against the configured transitions and their role. */
  changeStatus(actor: Actor, change: StatusChange): Promise<StatusChangeResult> {
    return this.db.transaction((tx) => this.apply(tx, change, actor));
  }

  /**
   * As changeStatus, inside the caller's transaction (e.g. publishing a whole day plan). With no
   * actor (a nightly job), the engine makes the change: no transition check.
   */
  changeStatusIn(tx: Tx, actor: Actor | null, change: StatusChange): Promise<StatusChangeResult> {
    return this.apply(tx, change, actor);
  }

  /**
   * A move the engine makes on someone's behalf, inside their transaction (e.g. issuing an invoice
   * moves its jobs to Invoiced): no configured transition is needed, and the person is recorded
   * (none for a nightly job).
   */
  moveIn(tx: Tx, actor: Actor | null, change: StatusChange): Promise<StatusChangeResult> {
    return this.apply(tx, change, actor, false);
  }

  /** The engine changes a job's status by itself (automatic transition): no role check. */
  changeStatusAutomatically(change: StatusChange): Promise<StatusChangeResult> {
    return this.db.transaction((tx) => this.apply(tx, change, null));
  }

  private async apply(tx: Tx, change: StatusChange, actor: Actor | null, checked = actor !== null): Promise<StatusChangeResult> {
    // Lock the job, then its project: changes on one project are serialised, so two jobs
    // finishing at once can't both miss that they were the last ones.
    const [job] = await tx
      .select({
        id: jobs.id,
        statusId: jobs.statusId,
        projectId: jobs.projectId,
        advertisementId: jobs.advertisementId,
        jobTypeId: jobs.typeId,
        effect: jobTypes.effect,
        phase: jobStatuses.phase,
        immoCompanyId: projects.immoCompanyId,
        assignedInstallerId: jobs.assignedInstallerId,
      })
      .from(jobs)
      .innerJoin(jobTypes, eq(jobTypes.id, jobs.typeId))
      .innerJoin(jobStatuses, eq(jobStatuses.id, jobs.statusId))
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(eq(jobs.id, change.jobId))
      .for('update', { of: jobs });
    const hidden =
      (actor?.immoCompanyId && actor.immoCompanyId !== job?.immoCompanyId) ||
      (actor?.role === 'INSTALLER' && job?.assignedInstallerId !== actor.id);
    if (!job || hidden) {
      throw new NotFoundException('Job not found');
    }
    if (change.expectedFromStatusId && change.expectedFromStatusId !== job.statusId) {
      throw new WorkflowError('The job status has changed meanwhile; reload and try again');
    }

    const [to] = await tx
      .select({ id: jobStatuses.id, phase: jobStatuses.phase })
      .from(jobStatuses)
      .where(and(eq(jobStatuses.id, change.toStatusId), eq(jobStatuses.active, true)));
    if (!to) throw new WorkflowError('Unknown status');
    const finishing = job.phase === 'IN_PROGRESS' && to.phase === 'WORK_DONE';
    if (change.usedItems && !finishing) {
      throw new BadRequestException('The materials used can only be given when finishing the work');
    }

    if (actor && checked) {
      const transitions = await tx
        .select()
        .from(jobStatusTransitions)
        .where(eq(jobStatusTransitions.fromStatusId, job.statusId));
      const photos = await tx.$count(jobPhotos, eq(jobPhotos.jobId, job.id));
      checkTransition(transitions, {
        fromStatusId: job.statusId,
        toStatusId: to.id,
        role: actor.role,
        hasPhoto: photos > 0,
        comment: change.comment,
      });
    }

    const state = await loadProjectState(tx, job.projectId);
    if (!state) throw new NotFoundException('Job not found');
    const { project, ads, jobs: projectJobs } = state;

    const plan = planJobPhaseChange(project, job, to.phase, ads, projectJobs);

    const now = new Date();
    // Planned again: no longer work that came back from an installer's day.
    await tx
      .update(jobs)
      .set({ statusId: to.id, statusChangedAt: now, ...(to.phase === 'PLANNED' ? { returnedFromDate: null } : {}) })
      .where(eq(jobs.id, job.id));
    await tx.insert(jobStatusHistory).values({
      jobId: job.id,
      fromStatusId: job.statusId,
      toStatusId: to.id,
      changedById: actor?.id ?? null,
      automatic: actor === null,
      comment: change.comment?.trim() || null,
    });
    await this.workflow.apply(tx, project.id, plan, actor, now);
    // The work was carried out on site: book its materials, as the installer confirmed them if they did.
    if (finishing) {
      if (change.usedItems) await this.saveUsedItems(tx, job.id, job.immoCompanyId, change.usedItems);
      await this.stock.recordJobExecution(tx, job.id, actor?.id ?? null);
    }

    return { jobId: job.id, fromStatusId: job.statusId, toStatusId: to.id };
  }

  /**
   * Stores what the installer really used and brought back next to the plan: `lines` is the
   * complete list, so a planned material missing from it was not used (0). A material that was
   * not planned gets a line of its own with a planned quantity of 0. Tools stay as planned.
   */
  private async saveUsedItems(tx: Tx, jobId: string, immoCompanyId: string, lines: UsedItemsInput): Promise<void> {
    const ids = [...new Set(lines.map((l) => l.itemId))];
    const found = ids.length
      ? await tx.select({ id: items.id, kind: items.kind, immoCompanyId: items.immoCompanyId }).from(items).where(inArray(items.id, ids))
      : [];
    for (const id of ids) {
      const item = found.find((i) => i.id === id);
      if (!item) throw new BadRequestException(`Unknown item ${id}`);
      if (item.kind !== 'MATERIAL') throw new BadRequestException('Only materials can be confirmed, not tools');
      if (item.immoCompanyId !== null && item.immoCompanyId !== immoCompanyId) {
        throw new BadRequestException('This material belongs to another immo company');
      }
    }

    const planned = await tx
      .select({ id: jobItems.id, itemId: jobItems.itemId, direction: jobItems.direction })
      .from(jobItems)
      .innerJoin(items, eq(items.id, jobItems.itemId))
      .where(and(eq(jobItems.jobId, jobId), eq(items.kind, 'MATERIAL')));
    const key = (l: { itemId: string; direction: string }) => `${l.itemId}:${l.direction}`;
    const given = new Map(lines.map((l) => [key(l), l.quantity]));
    for (const line of planned) {
      await tx
        .update(jobItems)
        .set({ usedQuantity: given.get(key(line)) ?? 0 })
        .where(eq(jobItems.id, line.id));
    }
    const plannedKeys = new Set(planned.map(key));
    const extra = lines.filter((l) => !plannedKeys.has(key(l)));
    if (extra.length) {
      await tx.insert(jobItems).values(extra.map((l) => ({ jobId, itemId: l.itemId, direction: l.direction, quantity: 0, usedQuantity: l.quantity })));
    }
  }
}
