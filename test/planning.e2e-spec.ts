import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { addDays, isoWeekday, secondsOfDay, zonedInstant } from '../src/planning/zoned-time.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };
type Stop = { type: string; jobs: { id: string; statusCode: string }[]; loads: { sku: string; quantity: number }[]; plannedArrival: string };
type Plan = { id: string; date: string; status: string; installerId: string; stops: Stop[] };

describe('Planning (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let admin: string, planner: string, installer: string, agent: string;
  let installerId: string, otherInstallerId: string, jobId: string;
  let ref: (list: string, code: string) => string;
  // A whole future working week: Monday to Friday.
  const today = new Date().toISOString().slice(0, 10);
  const monday = addDays(today, ((8 - isoWeekday(today)) % 7) || 7);
  const friday = addDays(monday, 4);

  beforeAll(async () => {
    t = await createTestApp();
    await t.db.update(s.settings).set({ value: 1 }).where(eq(s.settings.key, 'planningTimeLimitSeconds'));
    await t.db.delete(s.publicHolidays); // keep the week free of holidays, whatever the date
    const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };
    const [company] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', ...address }).returning();
    await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    installerId = (await t.createUser('INSTALLER', { email: 'i1@immoboost.be', password: pw })).id;
    otherInstallerId = (await t.createUser('INSTALLER', { email: 'i2@immoboost.be', password: pw })).id;
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: company.id, password: pw });
    [admin, planner, installer, agent] = await Promise.all(
      ['admin@immoboost.be', 'planner@immoboost.be', 'i1@immoboost.be', 'agent@a.be'].map((e) => t.signIn(e, pw)),
    );
    const config = (await t.http().get('/api/config').set('Cookie', admin)).body as Config;
    ref = (list, code) => config.lists[list].find((r) => r.code === code)!.id;

    // Catalog, a warehouse and one van (home base in Ghent).
    const add = async (body: object) => (await t.http().post('/api/items').set('Cookie', admin).send(body).expect(201)).body.id as string;
    const panel = await add({ sku: 'A-PANEL', name: 'Panel', kind: 'MATERIAL', immoCompanyId: company.id, volumeLiters: 30, weightKg: 4 });
    const block = await add({ sku: 'BLOCK', name: 'Concrete block', kind: 'MATERIAL', volumeLiters: 10, weightKg: 25 });
    const method = await t
      .http()
      .post('/api/installation-methods')
      .set('Cookie', admin)
      .send({
        code: 'BLOCKS',
        label: { nl: 'Blokken', fr: 'Blocs', en: 'Blocks' },
        advertisementTypeId: ref('advertisement-types', 'BILLBOARD'),
        installMinutes: 45,
        removeMinutes: 30,
        serviceMinutes: 15,
        groundTypeIds: [ref('ground-types', 'PAVEMENT')],
        items: [{ itemId: block, quantity: 4, returnedOnRemoval: true }],
      })
      .expect(201);
    await t
      .http()
      .post('/api/warehouses')
      .set('Cookie', admin)
      .send({ name: 'Depot', street: 'Dok', houseNumber: '5', postalCode: '9000', city: 'Gent', location: { lat: 51.07, lng: 3.73 } })
      .expect(201);
    await t
      .http()
      .post('/api/vans')
      .set('Cookie', admin)
      .send({ licensePlate: '1-ABC-123', installerId, street: 'Hoek', houseNumber: '1', postalCode: '9000', city: 'Gent', location: { lat: 51.05, lng: 3.72 }, capacityLiters: 3000, maxPayloadKg: 800 })
      .expect(201);

    // One project with a billboard to install, and one without a location.
    const project = async (location: object | null) =>
      (
        await t
          .http()
          .post('/api/projects')
          .set('Cookie', agent)
          .send({ street: 'Kerkstraat', houseNumber: '1', postalCode: '9000', city: 'Gent', location, purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') })
          .expect(201)
      ).body.id as string;
    const billboard = async (projectId: string) =>
      t
        .http()
        .post(`/api/projects/${projectId}/advertisements`)
        .set('Cookie', agent)
        .send({ typeId: ref('advertisement-types', 'BILLBOARD'), productItemId: panel, methodId: method.body.id, groundTypeId: ref('ground-types', 'PAVEMENT') })
        .expect(201);
    const located = await project({ lat: 51.04, lng: 3.7 });
    await billboard(located);
    await billboard(await project(null));
    jobId = (await t.http().get(`/api/projects/${located}`).set('Cookie', agent)).body.jobs[0].id;
  }, 60_000);
  afterAll(() => t.close());

  it('keeps working hours and days off per installer', async () => {
    const week = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startTime: '07:30', endTime: '16:00' }));
    const res = await t.http().put(`/api/installers/${installerId}/work-schedule`).set('Cookie', planner).send(week).expect(200);
    expect(res.body[0]).toEqual({ weekday: 1, startTime: '07:30', endTime: '16:00' });
    await t
      .http()
      .put(`/api/installers/${installerId}/work-schedule`)
      .set('Cookie', planner)
      .send([...week, { weekday: 1, startTime: '12:00', endTime: '13:00' }])
      .expect(400);
    await t.http().post(`/api/installers/${installerId}/absences`).set('Cookie', planner).send({ startDate: monday, endDate: monday, reason: 'Dentist' }).expect(201);

    // Installers see their own schedule, not each other's, and can't change it.
    await t.http().get(`/api/installers/${installerId}/work-schedule`).set('Cookie', installer).expect(200);
    await t.http().get(`/api/installers/${otherInstallerId}/work-schedule`).set('Cookie', installer).expect(404);
    await t.http().put(`/api/installers/${installerId}/work-schedule`).set('Cookie', installer).send([]).expect(403);
  });

  it('plans open work into draft day plans', async () => {
    await t.http().post('/api/planning/runs').set('Cookie', agent).send({ from: monday, to: friday }).expect(403);
    await t.http().post('/api/planning/runs').set('Cookie', planner).send({ from: '2020-01-06', to: '2020-01-10' }).expect(400);
    await t.http().post('/api/planning/runs').set('Cookie', planner).send({ from: monday, to: friday, installerIds: [otherInstallerId] }).expect(400); // no van

    const res = await t.http().post('/api/planning/runs').set('Cookie', planner).send({ from: monday, to: friday }).expect(200);
    expect(res.body.travelTimes).toBe('STRAIGHT_LINE');
    expect(res.body.unplanned).toEqual([{ jobId: expect.any(String), reason: 'NO_LOCATION' }]);
    expect(res.body.plans).toHaveLength(1);
    // Monday is a day off.
    expect(res.body.plans[0]).toMatchObject({ installerId, date: addDays(monday, 1), jobCount: 1 });

    const [plan] = (await t.http().get(`/api/day-plans?from=${monday}&to=${friday}`).set('Cookie', planner).expect(200)).body as Plan[];
    expect(plan.status).toBe('DRAFT');
    // The van is empty: first to the warehouse for the panel and blocks.
    expect(plan.stops.map((s) => s.type)).toEqual(['START', 'WAREHOUSE', 'JOB', 'END']);
    expect(plan.stops[1].loads.map((l) => `${l.quantity} ${l.sku}`)).toEqual(['1 A-PANEL', '4 BLOCK']);
    expect(plan.stops[2].jobs.map((j) => j.id)).toEqual([jobId]);
    expect(new Date(plan.stops[0].plannedArrival)).toEqual(zonedInstant(addDays(monday, 1), secondsOfDay('07:30'), 'Europe/Brussels'));

    // Drafts are the planner's business.
    expect((await t.http().get(`/api/day-plans?from=${monday}&to=${friday}`).set('Cookie', installer)).body).toEqual([]);

    // Planning again replaces the draft.
    const again = await t.http().post('/api/planning/runs').set('Cookie', planner).send({ from: monday, to: friday }).expect(200);
    expect(again.body.plans[0].id).not.toBe(plan.id);
    await t.http().get(`/api/day-plans/${plan.id}`).set('Cookie', planner).expect(404);
  });

  it('publishes a plan to the installer, and takes it back', async () => {
    const [plan] = (await t.http().get(`/api/day-plans?from=${monday}&to=${friday}`).set('Cookie', planner)).body as Plan[];
    const published = await t.http().post(`/api/day-plans/${plan.id}/publish`).set('Cookie', planner).expect(200);
    expect(published.body.status).toBe('PUBLISHED');
    expect(published.body.stops[2].jobs[0].statusCode).toBe('PLANNED');
    const [job] = await t.db.select().from(s.jobs).where(eq(s.jobs.id, jobId));
    expect(job).toMatchObject({ assignedInstallerId: installerId, plannedDate: plan.date });

    const mine = (await t.http().get(`/api/day-plans?from=${monday}&to=${friday}`).set('Cookie', installer).expect(200)).body as Plan[];
    expect(mine.map((p) => p.id)).toEqual([plan.id]);
    await t.http().post(`/api/day-plans/${plan.id}/publish`).set('Cookie', planner).expect(409);
    await t.http().delete(`/api/day-plans/${plan.id}`).set('Cookie', planner).expect(409);

    // A new run leaves published days alone and has nothing left to plan.
    const run = await t.http().post('/api/planning/runs').set('Cookie', planner).send({ from: monday, to: friday }).expect(200);
    expect(run.body.plans).toEqual([]);
    await t.http().get(`/api/day-plans/${plan.id}`).set('Cookie', planner).expect(200);

    const back = await t.http().post(`/api/day-plans/${plan.id}/unpublish`).set('Cookie', planner).expect(200);
    expect(back.body.status).toBe('DRAFT');
    expect(back.body.stops[2].jobs[0].statusCode).toBe('REQUESTED');
    const [after] = await t.db.select().from(s.jobs).where(eq(s.jobs.id, jobId));
    expect(after).toMatchObject({ assignedInstallerId: null, plannedDate: null });
    await t.http().delete(`/api/day-plans/${plan.id}`).set('Cookie', planner).expect(204);
  });

  it("won't take back a plan whose work has started", async () => {
    await t.http().post('/api/planning/runs').set('Cookie', planner).send({ from: monday, to: friday }).expect(200);
    const [plan] = (await t.http().get(`/api/day-plans?from=${monday}&to=${friday}`).set('Cookie', planner)).body as Plan[];
    await t.http().post(`/api/day-plans/${plan.id}/publish`).set('Cookie', planner).expect(200);
    await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', installer).send({ toStatusId: ref('job-statuses', 'IN_PROGRESS') }).expect(200);
    await t.http().post(`/api/day-plans/${plan.id}/unpublish`).set('Cookie', planner).expect(409);
  });
});
