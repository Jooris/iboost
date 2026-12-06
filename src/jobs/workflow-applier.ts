import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Actor } from '../auth/actor.js';
import type { Tx } from '../db/database.js';
import {
  advertisements,
  immoCompanies,
  installationMethods,
  items,
  jobItems,
  jobs,
  jobStatusHistory,
  jobTypes,
  methodItems,
  projects,
  routeStopJobs,
  urgencies,
  urgencyOverrides,
} from '../db/schema.js';
import { SettingsService } from '../settings/settings.service.js';
import type { JobEffect } from '../workflow/phases.js';
import type { NewJob, WorkflowPlan } from '../workflow/project-workflow.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import { deadlineFor } from '../workflow/working-days.js';
import { defaultAdvertisementStateId, defaultJobStatusId, defaultProjectStatusId } from './phase-defaults.js';

type JobItem = { itemId: string; direction: 'OUT' | 'IN'; quantity: number };

/**
 * Applies a WorkflowPlan inside the caller's transaction: creates jobs (type, deadline, duration,
 * materials), cancels jobs, and moves advertisements and the project to their new phase.
 */
@Injectable()
export class WorkflowApplier {
  constructor(private readonly settings: SettingsService) {}

  async apply(tx: Tx, projectId: string, plan: WorkflowPlan, actor: Actor | null, now = new Date()): Promise<string[]> {
    const created: string[] = [];
    for (const job of plan.createJobs) created.push(await this.createJob(tx, projectId, job, actor, now));
    if (plan.cancelJobIds.length) await this.cancelJobs(tx, plan.cancelJobIds, actor, now);

    for (const change of plan.advertisementChanges) {
      await tx
        .update(advertisements)
        .set({
          ...(change.phase && { stateId: await defaultAdvertisementStateId(tx, change.phase) }),
          ...(change.phase === 'ACTIVE' && { installedAt: now }),
          ...(change.phase === 'REMOVED' && { removedAt: now }),
          ...(change.hasSignedSticker !== undefined && { hasSignedSticker: change.hasSignedSticker }),
        })
        .where(eq(advertisements.id, change.id));
    }

    if (plan.projectPhase) {
      await tx
        .update(projects)
        .set({
          statusId: await defaultProjectStatusId(tx, plan.projectPhase),
          ...(plan.projectPhase === 'SIGNED' && { signedAt: now }),
          ...(plan.projectPhase === 'CLOSING' && { closeRequestedAt: now }),
          ...(plan.projectPhase === 'CLOSED' && { closedAt: now }),
        })
        .where(eq(projects.id, projectId));
    }
    return created;
  }

  private async createJob(tx: Tx, projectId: string, newJob: NewJob, actor: Actor | null, now: Date): Promise<string> {
    const [context] = await tx
      .select({
        immoCompanyId: projects.immoCompanyId,
        companyLocale: immoCompanies.defaultLocale,
        productItemId: advertisements.productItemId,
        methodId: advertisements.methodId,
        purposeId: advertisements.purposeId,
      })
      .from(advertisements)
      .innerJoin(projects, eq(projects.id, advertisements.projectId))
      .innerJoin(immoCompanies, eq(immoCompanies.id, projects.immoCompanyId))
      .where(eq(advertisements.id, newJob.advertisementId));

    const jobType = await this.jobType(tx, newJob);
    const deadlineDays = await this.deadlineWorkingDays(tx, newJob.urgencyId, context.immoCompanyId);
    const calendar = await this.settings.workCalendar(tx);
    const method = context.methodId
      ? (await tx.select().from(installationMethods).where(eq(installationMethods.id, context.methodId)))[0]
      : undefined;
    const methodMinutes = method && { INSTALL: method.installMinutes, REMOVE: method.removeMinutes, SERVICE: method.serviceMinutes, STICKER: undefined }[newJob.effect];

    const statusId = await defaultJobStatusId(tx, 'REQUESTED');
    const [job] = await tx
      .insert(jobs)
      .values({
        advertisementId: newJob.advertisementId,
        projectId,
        typeId: jobType.id,
        statusId,
        statusChangedAt: now,
        urgencyId: newJob.urgencyId,
        deadline: deadlineFor(deadlineDays, now, calendar),
        dependsOnJobId: newJob.dependsOnJobId ?? null,
        estimatedMinutes: jobType.defaultMinutes ?? methodMinutes ?? (await this.settings.get('defaultJobMinutes', tx)),
        description: newJob.description ?? null,
        requestedById: actor?.id ?? (await this.requesterOf(tx, newJob.advertisementId)),
      })
      .returning({ id: jobs.id });

    await tx.insert(jobStatusHistory).values({ jobId: job.id, toStatusId: statusId, changedById: actor?.id ?? null, automatic: actor === null });

    const lines = await this.itemsFor(tx, newJob.effect, context);
    if (lines.length) await tx.insert(jobItems).values(lines.map((l) => ({ ...l, jobId: job.id })));
    return job.id;
  }

  /** The requested type, or the configured default for the effect. */
  private async jobType(tx: Tx, newJob: NewJob) {
    const [row] = await tx
      .select({ id: jobTypes.id, defaultMinutes: jobTypes.defaultMinutes })
      .from(jobTypes)
      .where(
        newJob.jobTypeId
          ? eq(jobTypes.id, newJob.jobTypeId)
          : and(eq(jobTypes.effect, newJob.effect), eq(jobTypes.isDefaultForEffect, true)),
      );
    if (!row) throw new WorkflowError(`No default job type is configured for ${newJob.effect}`);
    return row;
  }

  /** The company's own deadline for this urgency, else the urgency's. */
  private async deadlineWorkingDays(tx: Tx, urgencyId: string, immoCompanyId: string): Promise<number> {
    const [row] = await tx
      .select({ standard: urgencies.deadlineWorkingDays, own: urgencyOverrides.deadlineWorkingDays })
      .from(urgencies)
      .leftJoin(
        urgencyOverrides,
        and(eq(urgencyOverrides.urgencyId, urgencies.id), eq(urgencyOverrides.immoCompanyId, immoCompanyId)),
      )
      .where(eq(urgencies.id, urgencyId));
    if (!row) throw new WorkflowError('Unknown urgency');
    return row.own ?? row.standard;
  }

  private async requesterOf(tx: Tx, advertisementId: string): Promise<string> {
    const [row] = await tx
      .select({ id: advertisements.createdById })
      .from(advertisements)
      .where(eq(advertisements.id, advertisementId));
    return row.id;
  }

  /**
   * What to bring and bring back, from the advertisement's product and installation method:
   * the method's tools for install, removal and service jobs; install brings the product and materials; removal brings back the
   * product and the materials marked as returned; a sticker job brings the company's
   * sold/rented sticker for the purpose (in the company's language when there is one).
   */
  private async itemsFor(
    tx: Tx,
    effect: JobEffect,
    ctx: { immoCompanyId: string; companyLocale: string; productItemId: string | null; methodId: string | null; purposeId: string },
  ): Promise<JobItem[]> {
    const lines: JobItem[] = [];
    const bom = ctx.methodId
      ? await tx
          .select({ itemId: methodItems.itemId, quantity: methodItems.quantity, returned: methodItems.returnedOnRemoval, kind: items.kind })
          .from(methodItems)
          .innerJoin(items, eq(items.id, methodItems.itemId))
          .where(eq(methodItems.methodId, ctx.methodId))
      : [];

    if (effect !== 'STICKER') {
      for (const b of bom.filter((x) => x.kind === 'TOOL')) lines.push({ itemId: b.itemId, direction: 'OUT', quantity: b.quantity });
    }
    const materials = bom.filter((x) => x.kind === 'MATERIAL');

    if (effect === 'INSTALL') {
      if (ctx.productItemId) lines.push({ itemId: ctx.productItemId, direction: 'OUT', quantity: 1 });
      for (const m of materials) lines.push({ itemId: m.itemId, direction: 'OUT', quantity: m.quantity });
    }
    if (effect === 'REMOVE') {
      if (ctx.productItemId) lines.push({ itemId: ctx.productItemId, direction: 'IN', quantity: 1 });
      for (const m of materials.filter((x) => x.returned)) lines.push({ itemId: m.itemId, direction: 'IN', quantity: m.quantity });
    }
    if (effect === 'STICKER') {
      const stickers = await tx
        .select({ id: items.id, locale: items.locale })
        .from(items)
        .where(
          and(
            eq(items.isSignedSticker, true),
            eq(items.active, true),
            eq(items.immoCompanyId, ctx.immoCompanyId),
            or(eq(items.purposeId, ctx.purposeId), isNull(items.purposeId)),
          ),
        );
      const sticker = stickers.find((x) => x.locale === ctx.companyLocale) ?? stickers[0];
      if (sticker) lines.push({ itemId: sticker.id, direction: 'OUT', quantity: 1 });
    }

    // One line per item and direction (a tool can also be in the material list).
    const merged = new Map<string, JobItem>();
    for (const l of lines) {
      const key = `${l.itemId}:${l.direction}`;
      const existing = merged.get(key);
      if (existing) existing.quantity = Math.max(existing.quantity, l.quantity);
      else merged.set(key, { ...l });
    }
    return [...merged.values()];
  }

  private async cancelJobs(tx: Tx, jobIds: string[], actor: Actor | null, now: Date): Promise<void> {
    const cancelled = await defaultJobStatusId(tx, 'CANCELLED');
    const current = await tx.select({ id: jobs.id, statusId: jobs.statusId }).from(jobs).where(inArray(jobs.id, jobIds));
    await tx.update(jobs).set({ statusId: cancelled, statusChangedAt: now, plannedDate: null, assignedInstallerId: null }).where(inArray(jobs.id, jobIds));
    await tx.delete(routeStopJobs).where(inArray(routeStopJobs.jobId, jobIds));
    await tx.insert(jobStatusHistory).values(
      current.map((j) => ({
        jobId: j.id,
        fromStatusId: j.statusId,
        toStatusId: cancelled,
        changedById: actor?.id ?? null,
        automatic: actor === null,
      })),
    );
  }
}
