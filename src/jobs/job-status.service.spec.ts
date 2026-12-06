import { NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Actor } from '../auth/actor.js';
import type { Database } from '../db/database.js';
import * as s from '../db/schema.js';
import { seedDefaults } from '../db/seed/seed-defaults.js';
import { createTestDatabase } from '../db/test-database.testing.js';
import { SettingsService } from '../settings/settings.service.js';
import { StockService } from '../stock/stock.service.js';
import { WorkflowError } from '../workflow/workflow-error.js';
import { AutoTransitionScheduler } from './auto-transition.scheduler.js';
import { JobStatusService } from './job-status.service.js';
import { WorkflowApplier } from './workflow-applier.js';

describe('JobStatusService + AutoTransitionScheduler (PGlite)', () => {
  let t: Awaited<ReturnType<typeof createTestDatabase>>;
  let db: Database;
  let service: JobStatusService;
  let scheduler: AutoTransitionScheduler;
  /** Reference ids by table and code. */
  const ref: Record<string, Record<string, string>> = {};
  let agent: Actor, otherAgent: Actor, planner: Actor, installer: Actor;

  const refIds = async (name: string, table: typeof s.purposes) => {
    const rows = await db.select({ id: table.id, code: table.code }).from(table);
    ref[name] = Object.fromEntries(rows.map((r) => [r.code, r.id]));
  };

  const user = async (role: Actor['role'], immoCompanyId: string | null, email: string): Promise<Actor> => {
    const [u] = await db.insert(s.users).values({ email, firstName: 'T', lastName: 'User', role, immoCompanyId }).returning();
    return { id: u.id, email, firstName: u.firstName, lastName: u.lastName, role, locale: u.locale, immoCompanyId };
  };

  const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };

  /** A project with one billboard and one job of the given type, in the given status. */
  const scenario = async (opts: { jobType: string; jobStatus: string; adState: string; projectStatus?: string }) => {
    const [project] = await db
      .insert(s.projects)
      .values({
        ...address,
        immoCompanyId: agent.immoCompanyId!,
        responsibleAgentId: agent.id,
        createdById: agent.id,
        purposeId: ref.purposes.FOR_SALE,
        realEstateTypeId: ref.realEstateTypes.HOUSE,
        urgencyId: ref.urgencies.NORMAL,
        statusId: ref.projectStatuses[opts.projectStatus ?? 'OPEN'],
      })
      .returning();
    const [ad] = await db
      .insert(s.advertisements)
      .values({
        projectId: project.id,
        typeId: ref.advertisementTypes.BILLBOARD,
        purposeId: ref.purposes.FOR_SALE,
        urgencyId: ref.urgencies.NORMAL,
        stateId: ref.advertisementStates[opts.adState],
        createdById: agent.id,
      })
      .returning();
    const [job] = await db
      .insert(s.jobs)
      .values({
        advertisementId: ad.id,
        projectId: project.id,
        typeId: ref.jobTypes[opts.jobType],
        statusId: ref.jobStatuses[opts.jobStatus],
        urgencyId: ref.urgencies.NORMAL,
        deadline: '2026-12-31',
        estimatedMinutes: 30,
        requestedById: agent.id,
        assignedInstallerId: installer.id,
      })
      .returning();
    return { project, ad, job };
  };

  const addPhoto = (jobId: string) =>
    db.insert(s.jobPhotos).values({ jobId, storageKey: `photos/${jobId}.jpg`, contentType: 'image/jpeg', uploadedById: installer.id });

  const jobStatusCode = async (jobId: string) => {
    const [row] = await db
      .select({ code: s.jobStatuses.code })
      .from(s.jobs)
      .innerJoin(s.jobStatuses, eq(s.jobStatuses.id, s.jobs.statusId))
      .where(eq(s.jobs.id, jobId));
    return row.code;
  };

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db as unknown as Database;
    await seedDefaults(t.db);
    for (const [name, table] of Object.entries({
      purposes: s.purposes,
      realEstateTypes: s.realEstateTypes,
      urgencies: s.urgencies,
      projectStatuses: s.projectStatuses,
      advertisementTypes: s.advertisementTypes,
      advertisementStates: s.advertisementStates,
      jobTypes: s.jobTypes,
      jobStatuses: s.jobStatuses,
    })) {
      await refIds(name, table as unknown as typeof s.purposes);
    }
    const [company] = await db.insert(s.immoCompanies).values({ name: 'Immo A', ...address }).returning();
    const [other] = await db.insert(s.immoCompanies).values({ name: 'Immo B', ...address }).returning();
    agent = await user('IMMO_AGENT', company.id, 'agent@a.be');
    otherAgent = await user('IMMO_AGENT', other.id, 'agent@b.be');
    planner = await user('PLANNER', null, 'planner@immoboost.be');
    installer = await user('INSTALLER', null, 'installer@immoboost.be');

    const settings = new SettingsService(db);
    service = new JobStatusService(db, new WorkflowApplier(settings), new StockService(db));
    scheduler = new AutoTransitionScheduler(db, settings, service);
  }, 60_000);
  afterAll(() => t.close());

  it('requires a photo before the installer can finish', async () => {
    const { job } = await scenario({ jobType: 'INSTALL', jobStatus: 'IN_PROGRESS', adState: 'REQUESTED' });
    await expect(service.changeStatus(installer, { jobId: job.id, toStatusId: ref.jobStatuses.FINISHED })).rejects.toThrow(
      /photo/,
    );
  });

  it('finishing an install puts the advertisement on site and logs the change', async () => {
    const { job, ad } = await scenario({ jobType: 'INSTALL', jobStatus: 'IN_PROGRESS', adState: 'REQUESTED' });
    await addPhoto(job.id);
    await service.changeStatus(installer, { jobId: job.id, toStatusId: ref.jobStatuses.FINISHED });

    expect(await jobStatusCode(job.id)).toBe('FINISHED');
    const [after] = await db.select().from(s.advertisements).where(eq(s.advertisements.id, ad.id));
    expect(after.stateId).toBe(ref.advertisementStates.ACTIVE);
    expect(after.installedAt).toBeInstanceOf(Date);
    const history = await db.select().from(s.jobStatusHistory).where(eq(s.jobStatusHistory.jobId, job.id));
    expect(history).toMatchObject([{ changedById: installer.id, automatic: false }]);
  });

  it("hides jobs from installers they aren't assigned to", async () => {
    const { job } = await scenario({ jobType: 'INSTALL', jobStatus: 'IN_PROGRESS', adState: 'REQUESTED' });
    await db.update(s.jobs).set({ assignedInstallerId: null }).where(eq(s.jobs.id, job.id));
    await addPhoto(job.id);
    await expect(service.changeStatus(installer, { jobId: job.id, toStatusId: ref.jobStatuses.FINISHED })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('only lets ImmoBoost validate, and hides other companies’ jobs', async () => {
    const { job } = await scenario({ jobType: 'INSTALL', jobStatus: 'FINISHED', adState: 'ACTIVE' });
    await expect(service.changeStatus(agent, { jobId: job.id, toStatusId: ref.jobStatuses.VALIDATED })).rejects.toThrow(
      WorkflowError,
    );
    await expect(
      service.changeStatus(otherAgent, { jobId: job.id, toStatusId: ref.jobStatuses.VALIDATED }),
    ).rejects.toThrow(NotFoundException);
    await service.changeStatus(planner, { jobId: job.id, toStatusId: ref.jobStatuses.VALIDATED });
    expect(await jobStatusCode(job.id)).toBe('VALIDATED');
  });

  it('lets the customer reject with a comment', async () => {
    const { job } = await scenario({ jobType: 'INSTALL', jobStatus: 'VALIDATED', adState: 'ACTIVE' });
    await expect(service.changeStatus(agent, { jobId: job.id, toStatusId: ref.jobStatuses.REJECTED })).rejects.toThrow(
      /comment/,
    );
    await service.changeStatus(agent, { jobId: job.id, toStatusId: ref.jobStatuses.REJECTED, comment: 'Panel is crooked' });
    expect(await jobStatusCode(job.id)).toBe('REJECTED');
  });

  it('refuses a change based on a stale status', async () => {
    const { job } = await scenario({ jobType: 'INSTALL', jobStatus: 'VALIDATED', adState: 'ACTIVE' });
    await expect(
      service.changeStatus(agent, {
        jobId: job.id,
        toStatusId: ref.jobStatuses.APPROVED,
        expectedFromStatusId: ref.jobStatuses.FINISHED,
      }),
    ).rejects.toThrow(/changed meanwhile/);
  });

  it('closes a closing project when its last removal is finished', async () => {
    const { job, project, ad } = await scenario({
      jobType: 'REMOVE',
      jobStatus: 'IN_PROGRESS',
      adState: 'ACTIVE',
      projectStatus: 'CLOSING',
    });
    await addPhoto(job.id);
    await service.changeStatus(installer, { jobId: job.id, toStatusId: ref.jobStatuses.FINISHED });
    const [p] = await db.select().from(s.projects).where(eq(s.projects.id, project.id));
    expect(p.statusId).toBe(ref.projectStatuses.CLOSED);
    expect(p.closedAt).toBeInstanceOf(Date);
    const [a] = await db.select().from(s.advertisements).where(eq(s.advertisements.id, ad.id));
    expect(a.stateId).toBe(ref.advertisementStates.REMOVED);
  });

  it('approves validated work automatically after 5 working days', async () => {
    // Jobs of earlier tests: entered their status after the moments simulated below.
    await db.update(s.jobs).set({ statusChangedAt: new Date('2026-12-14T10:00:00Z') });
    const old = await scenario({ jobType: 'INSTALL', jobStatus: 'VALIDATED', adState: 'ACTIVE' });
    const recent = await scenario({ jobType: 'INSTALL', jobStatus: 'VALIDATED', adState: 'ACTIVE' });
    const finished = await scenario({ jobType: 'INSTALL', jobStatus: 'FINISHED', adState: 'ACTIVE' });
    // Validated Monday 7 Dec; Monday 14 Dec is the 5th working day after.
    for (const { job } of [old, finished]) {
      await db.update(s.jobs).set({ statusChangedAt: new Date('2026-12-07T10:00:00Z') }).where(eq(s.jobs.id, job.id));
    }
    await db.update(s.jobs).set({ statusChangedAt: new Date('2026-12-10T10:00:00Z') }).where(eq(s.jobs.id, recent.job.id));

    expect(await scheduler.run(new Date('2026-12-11T12:00:00Z'))).toBe(0);
    expect(await scheduler.run(new Date('2026-12-14T08:00:00Z'))).toBe(1);

    expect(await jobStatusCode(old.job.id)).toBe('APPROVED');
    expect(await jobStatusCode(recent.job.id)).toBe('VALIDATED');
    expect(await jobStatusCode(finished.job.id)).toBe('FINISHED'); // ImmoBoost hasn't validated yet
    const history = await db.select().from(s.jobStatusHistory).where(eq(s.jobStatusHistory.jobId, old.job.id));
    expect(history).toMatchObject([{ changedById: null, automatic: true, toStatusId: ref.jobStatuses.APPROVED }]);

    // Running again changes nothing.
    expect(await scheduler.run(new Date('2026-12-14T09:00:00Z'))).toBe(0);
  });
});
