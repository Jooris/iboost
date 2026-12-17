import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { NightlyService } from '../src/nightly/nightly.service.js';
import { addDays } from '../src/planning/zoned-time.js';
import { localDate } from '../src/workflow/working-days.js';
import { codaStatement } from './support/coda.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };
type Run = { job: string; day: string; status: string; actions: s.NightlyAction[]; startedBy: { firstName: string } | null };

describe('Nightly jobs and their log (e2e)', () => {
  let t: TestApp;
  let nightly: NightlyService;
  const pw = 'correct horse battery';
  let admin: string, planner: string;
  let annId: string, companyId: string;
  const today = localDate(new Date(), 'Europe/Brussels');
  const yesterday = addDays(today, -1);
  const job: Record<string, string> = {};
  const plans: Record<string, string> = {};

  const jobRow = async (id: string) =>
    (
      await t.db
        .select({ phase: s.jobStatuses.phase, plannedDate: s.jobs.plannedDate, assignedInstallerId: s.jobs.assignedInstallerId, returnedFromDate: s.jobs.returnedFromDate })
        .from(s.jobs)
        .innerJoin(s.jobStatuses, eq(s.jobStatuses.id, s.jobs.statusId))
        .where(eq(s.jobs.id, id))
    )[0];
  const planStatus = async (id: string) => (await t.db.select({ status: s.dayPlans.status }).from(s.dayPlans).where(eq(s.dayPlans.id, id)))[0].status;

  beforeAll(async () => {
    t = await createTestApp();
    nightly = t.app.get(NightlyService);
    await t.db.delete(s.publicHolidays);
    [{ id: companyId }] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' }).returning();
    await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    annId = (await t.createUser('INSTALLER', { email: 'ann@immoboost.be', password: pw })).id;
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: companyId, password: pw });
    const agent = await t.signIn('agent@a.be', pw);
    [admin, planner] = await Promise.all(['admin@immoboost.be', 'planner@immoboost.be'].map((e) => t.signIn(e, pw)));
    const config = (await t.http().get('/api/config').set('Cookie', admin)).body as Config;
    const ref = (list: string, code: string) => config.lists[list].find((r) => r.code === code)!.id;

    await t
      .http()
      .post('/api/vans')
      .set('Cookie', admin)
      .send({ licensePlate: '1-ANN-001', installerId: annId, street: 'Dok', houseNumber: '5', postalCode: '9000', city: 'Gent', location: { lat: 51.05, lng: 3.72 }, capacityLiters: 3000, maxPayloadKg: 800 })
      .expect(201);
    const jobAt = async (lat: number) => {
      const project = await t
        .http()
        .post('/api/projects')
        .set('Cookie', agent)
        .send({ street: 'Kerkstraat', houseNumber: String(lat), postalCode: '9000', city: 'Gent', location: { lat, lng: 3.7 }, purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') })
        .expect(201);
      await t.http().post(`/api/projects/${project.body.id}/advertisements`).set('Cookie', agent).send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: await t.billboard(project.body.immoCompanyId) }).expect(201);
      return (await t.http().get(`/api/projects/${project.body.id}`).set('Cookie', agent)).body.jobs[0].id as string;
    };
    job.yesterday = await jobAt(51.04);
    job.today = await jobAt(51.03);
    await t.db.update(s.jobs).set({ deadline: addDays(today, 30), estimatedMinutes: 30 }).where(inArray(s.jobs.id, Object.values(job)));

    const move = (jobId: string) =>
      t.http().post('/api/planning/moves').set('Cookie', planner).send({ jobIds: [jobId], toInstallerId: annId, toDate: today, position: 0, force: true }).expect(200);
    // Yesterday's day: published, never closed by Ann (planned today, then moved back a day).
    plans.yesterday = (await move(job.yesterday)).body.dayPlans[0].id;
    await t.http().post(`/api/day-plans/${plans.yesterday}/publish`).set('Cookie', planner).expect(200);
    await t.db.update(s.dayPlans).set({ date: yesterday }).where(eq(s.dayPlans.id, plans.yesterday));
    await t.db.update(s.jobs).set({ plannedDate: yesterday }).where(eq(s.jobs.id, job.yesterday));
    // Today's day: still a concept.
    plans.today = (await move(job.today)).body.dayPlans[0].id;
  }, 60_000);
  afterAll(() => t.close());

  it('publishes the concepts for the new day', async () => {
    const run = await nightly.run('PUBLISH_PLANS', yesterday, null);
    expect(run).toMatchObject({ status: 'OK', actions: [{ kind: 'PLAN_PUBLISHED', dayPlanId: plans.today, installer: 'Test INSTALLER', date: today, jobs: 1 }] });
    expect(await planStatus(plans.today)).toBe('PUBLISHED');
    expect(await jobRow(job.today)).toMatchObject({ phase: 'PLANNED', plannedDate: today, assignedInstallerId: annId });
    // Once per night: a second scheduled run for the same day does nothing.
    expect(await nightly.run('PUBLISH_PLANS', yesterday, null)).toBeNull();
  });

  it('sends the work the installer did not do back to the backlog', async () => {
    const run = await nightly.run('RETURN_OPEN_WORK', yesterday, null);
    expect(run).toMatchObject({ status: 'OK', actions: [{ kind: 'DAY_CLOSED', dayPlanId: plans.yesterday, installer: 'Test INSTALLER', date: yesterday, returnedJobs: 1 }] });
    expect(await planStatus(plans.yesterday)).toBe('DONE');
    expect(await jobRow(job.yesterday)).toMatchObject({ phase: 'REQUESTED', plannedDate: null, assignedInstallerId: null, returnedFromDate: yesterday });
    // Today's day is not touched.
    expect(await planStatus(plans.today)).toBe('PUBLISHED');
    // The planner sees it in the planning changes.
    const changes = (await t.http().get('/api/planning/changes').set('Cookie', planner).expect(200)).body as { kind: string; jobIds: string[] }[];
    expect(changes).toMatchObject([{ kind: 'NOT_COMPLETED', jobIds: [job.yesterday] }]);
  });

  it('reads the bank statements and checks every payment against its invoice', async () => {
    const issued = { immoCompanyId: companyId, periodStart: yesterday, periodEnd: yesterday, status: 'ISSUED' as const, totalCents: 12100 };
    await t.db.insert(s.invoices).values([
      { ...issued, number: '2026-0001', structuredReference: '000000000101' },
      { ...issued, number: '2026-0002', structuredReference: '000000000202' },
    ]);
    await t.statements.put(
      'inbox/today.cod',
      codaStatement([
        { ref: 'N1', cents: 12100, valueDate: '171226', structured: '000000000101' },
        { ref: 'N2', cents: 10000, valueDate: '171226', structured: '000000000202' },
        { ref: 'N3', cents: 5000, valueDate: '171226', communication: 'huur december', name: 'Jansens' },
      ]),
    );
    const run = await nightly.run('CHECK_PAYMENTS', yesterday, null);
    expect(run).toMatchObject({
      status: 'OK',
      actions: [
        { kind: 'STATEMENT_READ', filename: 'today.cod', matched: 1, deviating: 1, unmatched: 1 },
        { kind: 'PAYMENT_OK', invoiceNumber: '2026-0001', company: 'Immo A', amountCents: 12100 },
        { kind: 'PAYMENT_DEVIATING', invoiceNumber: '2026-0002', amountCents: 10000, totalCents: 12100, paidCents: 10000 },
        { kind: 'PAYMENT_UNMATCHED', amountCents: 5000, counterparty: 'Jansens' },
      ],
    });
    // The next check only reports what came in since.
    const again = await nightly.run('CHECK_PAYMENTS', today, null);
    expect(again).toMatchObject({ status: 'OK', actions: [] });
  });

  it('shows the log to admins, who can run a job now', async () => {
    await t.http().get('/api/nightly-runs').set('Cookie', planner).expect(403);
    await t.http().post('/api/nightly-runs').set('Cookie', admin).send({ job: 'NOPE' }).expect(400);
    const now = await t.http().post('/api/nightly-runs').set('Cookie', admin).send({ job: 'RETURN_OPEN_WORK' }).expect(200);
    expect(now.body).toMatchObject({ job: 'RETURN_OPEN_WORK', status: 'OK', actions: [] });

    const log = (await t.http().get('/api/nightly-runs').set('Cookie', admin).expect(200)).body as Run[];
    expect(log.map((r) => r.job)).toEqual(['RETURN_OPEN_WORK', 'CHECK_PAYMENTS', 'CHECK_PAYMENTS', 'RETURN_OPEN_WORK', 'PUBLISH_PLANS']);
    expect(log[0].startedBy).toMatchObject({ firstName: expect.any(String) });
    expect(log[1].startedBy).toBeNull();
  });
});
