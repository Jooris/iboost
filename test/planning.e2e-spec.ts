import { EventEmitter2 } from '@nestjs/event-emitter';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { DayPlanChanged, DayPlanPublished } from '../src/planning/day-plan-changed.event.js';
import { addDays, isoWeekday, secondsOfDay, zonedInstant } from '../src/planning/zoned-time.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };
type Stop = { type: string; jobs: { id: string; statusCode: string }[]; loads: { sku: string; quantity: number }[]; plannedArrival: string };
type Plan = { id: string; date: string; status: string; installerId: string; home: { lat: number; lng: number } | null; stops: Stop[] };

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
    await t.db.update(s.items).set({ isBillboard: true }).where(eq(s.items.id, panel));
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
        .send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: panel, methodId: method.body.id, groundTypeId: ref('ground-types', 'PAVEMENT') })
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
    // The day starts and ends at the van's home base.
    expect(plan.home).toEqual({ lat: 51.05, lng: 3.72 });
    expect(plan.stops[1].loads.map((l) => `${l.quantity} ${l.sku}`)).toEqual(['1 A-PANEL', '4 BLOCK']);
    expect(plan.stops[2].jobs.map((j) => j.id)).toEqual([jobId]);
    expect(new Date(plan.stops[0].plannedArrival)).toEqual(zonedInstant(addDays(monday, 1), secondsOfDay('07:30'), 'Europe/Brussels'));

    // The job stays to plan, and the list says which concept day holds it.
    const open = (await t.http().get('/api/jobs?phases=REQUESTED').set('Cookie', planner).expect(200)).body.items as { id: string; draftDate: string | null }[];
    expect(open.find((j) => j.id === jobId)?.draftDate).toBe(addDays(monday, 1));
    expect(open.filter((j) => j.id !== jobId).every((j) => j.draftDate === null)).toBe(true);

    // Drafts are the planner's business.
    expect((await t.http().get(`/api/day-plans?from=${monday}&to=${friday}`).set('Cookie', installer)).body).toEqual([]);

    // Planning again replaces the draft.
    const again = await t.http().post('/api/planning/runs').set('Cookie', planner).send({ from: monday, to: friday }).expect(200);
    expect(again.body.plans[0].id).not.toBe(plan.id);
    await t.http().get(`/api/day-plans/${plan.id}`).set('Cookie', planner).expect(404);
  });

  it('publishes a plan to the installer, and takes it back', async () => {
    const [plan] = (await t.http().get(`/api/day-plans?from=${monday}&to=${friday}`).set('Cookie', planner)).body as Plan[];
    const publishedEvents: DayPlanPublished[] = [];
    t.app.get(EventEmitter2).on(DayPlanPublished.event, (e: DayPlanPublished) => publishedEvents.push(e));
    const published = await t.http().post(`/api/day-plans/${plan.id}/publish`).set('Cookie', planner).expect(200);
    expect(published.body.status).toBe('PUBLISHED');
    // The installer's push notification hangs on this.
    expect(publishedEvents).toEqual([expect.objectContaining({ dayPlanId: plan.id, installerId, date: plan.date })]);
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
    const cleared = (await t.http().get('/api/jobs?phases=REQUESTED').set('Cookie', planner).expect(200)).body.items as { id: string; draftDate: string | null }[];
    expect(cleared.find((j) => j.id === jobId)?.draftDate).toBeNull();
  });

  it("won't take back a plan whose work has started", async () => {
    await t.http().post('/api/planning/runs').set('Cookie', planner).send({ from: monday, to: friday }).expect(200);
    const [plan] = (await t.http().get(`/api/day-plans?from=${monday}&to=${friday}`).set('Cookie', planner)).body as Plan[];
    await t.http().post(`/api/day-plans/${plan.id}/publish`).set('Cookie', planner).expect(200);
    await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', installer).send({ toStatusId: ref('job-statuses', 'IN_PROGRESS') }).expect(200);
    await t.http().post(`/api/day-plans/${plan.id}/unpublish`).set('Cookie', planner).expect(409);
  });
});

describe('Changing plans by hand (e2e)', () => {
  type EditStop = Stop & { id: string; sequence: number };
  type EditPlan = Omit<Plan, 'stops'> & { stops: EditStop[]; warnings: { code: string }[]; changedAt: string | null };
  type Warning = { code: string; minutesLate?: number; plans?: { installerId: string; date: string }[] };

  let t: TestApp;
  const pw = 'correct horse battery';
  let planner: string, ann: string, agent: string, immoAdmin: string;
  let annId: string, bobId: string, casId: string;
  let ref: (list: string, code: string) => string;
  const job: Record<'a' | 'b' | 'c' | 'long', string> = { a: '', b: '', c: '', long: '' };
  const events: DayPlanChanged[] = [];
  const today = new Date().toISOString().slice(0, 10);
  const monday = addDays(today, ((8 - isoWeekday(today)) % 7) || 7);
  const tuesday = addDays(monday, 1);
  const wednesday = addDays(monday, 2);

  const plans = async () =>
    (await t.http().get(`/api/day-plans?from=${monday}&to=${addDays(monday, 4)}`).set('Cookie', planner).expect(200)).body as EditPlan[];
  const planOf = async (installerId: string, date: string) => (await plans()).find((p) => p.installerId === installerId && p.date === date);
  /** The jobs of each job stop, in order. */
  const order = (plan: EditPlan | undefined) => plan?.stops.filter((s) => s.type === 'JOB').map((s) => s.jobs.map((j) => j.id).join('+'));
  const stopOf = (plan: EditPlan | undefined, jobId: string) => plan!.stops.find((s) => s.jobs.some((j) => j.id === jobId))!;
  const move = (body: object) => t.http().post('/api/planning/moves').set('Cookie', planner).send(body);
  const jobRow = async (id: string) => (await t.db.select().from(s.jobs).where(eq(s.jobs.id, id)))[0];
  const phaseOf = async (id: string) =>
    (await t.db.select({ code: s.jobStatuses.code }).from(s.jobs).innerJoin(s.jobStatuses, eq(s.jobStatuses.id, s.jobs.statusId)).where(eq(s.jobs.id, id)))[0].code;

  beforeAll(async () => {
    t = await createTestApp();
    t.app.get(EventEmitter2).on(DayPlanChanged.event, (e: DayPlanChanged) => events.push(e));
    await t.db.delete(s.publicHolidays);
    const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };
    const [company] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', ...address }).returning();
    const admin = await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    annId = (await t.createUser('INSTALLER', { email: 'ann@immoboost.be', password: pw })).id;
    bobId = (await t.createUser('INSTALLER', { email: 'bob@immoboost.be', password: pw })).id;
    casId = (await t.createUser('INSTALLER', { email: 'cas@immoboost.be', password: pw })).id; // no van
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: company.id, password: pw });
    await t.createUser('IMMO_ADMIN', { email: 'boss@a.be', immoCompanyId: company.id, password: pw });
    const adminCookie = await t.signIn(admin.email, pw);
    [planner, ann, agent, immoAdmin] = await Promise.all(['planner@immoboost.be', 'ann@immoboost.be', 'agent@a.be', 'boss@a.be'].map((e) => t.signIn(e, pw)));
    const config = (await t.http().get('/api/config').set('Cookie', adminCookie)).body as Config;
    ref = (list, code) => config.lists[list].find((r) => r.code === code)!.id;

    const add = async (body: object) => (await t.http().post('/api/items').set('Cookie', adminCookie).send(body).expect(201)).body.id as string;
    const panel = await add({ sku: 'A-PANEL', name: 'Panel', kind: 'MATERIAL', immoCompanyId: company.id, volumeLiters: 30, weightKg: 4 });
    await t.db.update(s.items).set({ isBillboard: true }).where(eq(s.items.id, panel));
    const block = await add({ sku: 'BLOCK', name: 'Concrete block', kind: 'MATERIAL', volumeLiters: 10, weightKg: 25 });
    const method = await t
      .http()
      .post('/api/installation-methods')
      .set('Cookie', adminCookie)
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
    const place = { street: 'Dok', houseNumber: '5', postalCode: '9000', city: 'Gent' };
    await t.http().post('/api/warehouses').set('Cookie', adminCookie).send({ name: 'Depot', ...place, location: { lat: 51.07, lng: 3.73 } }).expect(201);
    for (const [licensePlate, installerId] of [['1-ANN-001', annId], ['1-BOB-002', bobId]]) {
      await t
        .http()
        .post('/api/vans')
        .set('Cookie', adminCookie)
        .send({ licensePlate, installerId, ...place, location: { lat: 51.05, lng: 3.72 }, capacityLiters: 3000, maxPayloadKg: 800 })
        .expect(201);
    }

    const jobAt = async (lat: number) => {
      const project = await t
        .http()
        .post('/api/projects')
        .set('Cookie', agent)
        .send({ street: 'Kerkstraat', houseNumber: String(lat), postalCode: '9000', city: 'Gent', location: { lat, lng: 3.7 }, purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') })
        .expect(201);
      await t
        .http()
        .post(`/api/projects/${project.body.id}/advertisements`)
        .set('Cookie', agent)
        .send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: panel, methodId: method.body.id, groundTypeId: ref('ground-types', 'PAVEMENT') })
        .expect(201);
      return (await t.http().get(`/api/projects/${project.body.id}`).set('Cookie', agent)).body.jobs[0].id as string;
    };
    job.a = await jobAt(51.04);
    job.b = await jobAt(51.03);
    job.c = await jobAt(51.02);
    job.long = await jobAt(51.01);
    // No deadline trouble in these tests, and one job that takes a whole day.
    await t.db.update(s.jobs).set({ deadline: addDays(monday, 60) }).where(inArray(s.jobs.id, Object.values(job)));
    await t.db.update(s.jobs).set({ estimatedMinutes: 600 }).where(eq(s.jobs.id, job.long));
  }, 60_000);
  afterAll(() => t.close());

  it('refuses installers and the immo roles', async () => {
    for (const cookie of [ann, agent, immoAdmin]) {
      await t.http().post('/api/planning/moves').set('Cookie', cookie).send({ jobIds: [job.a], toInstallerId: annId, toDate: monday, position: 0 }).expect(403);
      await t.http().delete(`/api/planning/stops/${job.a}`).set('Cookie', cookie).expect(403);
    }
  });

  it('plans open jobs by hand into a new draft, in the chosen place', async () => {
    const first = await move({ jobIds: [job.a], toInstallerId: annId, toDate: monday, position: 0 }).expect(200);
    expect(first.body.warnings).toEqual([]);
    expect(first.body.dayPlans).toHaveLength(1);
    const [plan] = first.body.dayPlans as EditPlan[];
    expect(plan).toMatchObject({ installerId: annId, date: monday, status: 'DRAFT' });
    // Times and loads are worked out: first to the warehouse for the materials.
    expect(plan.stops.map((x) => x.type)).toEqual(['START', 'WAREHOUSE', 'JOB', 'END']);
    expect(plan.stops[1].loads.map((l) => `${l.quantity} ${l.sku}`)).toEqual(['1 A-PANEL', '4 BLOCK']);
    expect(new Date(plan.stops[0].plannedArrival)).toEqual(zonedInstant(monday, secondsOfDay('08:00'), 'Europe/Brussels'));
    expect(await phaseOf(job.a)).toBe('REQUESTED');

    await move({ jobIds: [job.b], toInstallerId: annId, toDate: monday, position: 0 }).expect(200);
    await move({ jobIds: [job.c], toInstallerId: annId, toDate: monday, position: 2 }).expect(200);
    const after = await planOf(annId, monday);
    expect(after!.id).toBe(plan.id);
    expect(order(after)).toEqual([job.b, job.a, job.c]);
    expect(after!.stops.map((x) => x.sequence)).toEqual(after!.stops.map((_, i) => i));

    // A job in a plan is moved by its stop; a position past the end is refused.
    await move({ jobIds: [job.a], toInstallerId: annId, toDate: monday, position: 0 }).expect(409);
    await move({ jobIds: [job.long], toInstallerId: annId, toDate: monday, position: 4 }).expect(400);
    await move({ jobIds: [job.long], toInstallerId: casId, toDate: monday, position: 0 }).expect(409); // no van
  });

  it('moves a stop within its day, keeping its id', async () => {
    const plan = await planOf(annId, monday);
    const stop = stopOf(plan, job.c);
    const res = await move({ routeStopId: stop.id, toInstallerId: annId, toDate: monday, position: 0 }).expect(200);
    const [after] = res.body.dayPlans as EditPlan[];
    expect(order(after)).toEqual([job.c, job.b, job.a]);
    expect(stopOf(after, job.c).id).toBe(stop.id);
    expect(after.stops.map((x) => x.sequence)).toEqual(after.stops.map((_, i) => i));
    // The first job stop now starts earlier than it did as the last one.
    expect(Date.parse(stopOf(after, job.c).plannedArrival)).toBeLessThan(Date.parse(stop.plannedArrival));
  });

  it('moves a stop to another installer and day, and takes it out again', async () => {
    const stop = stopOf(await planOf(annId, monday), job.a);
    const res = await move({ routeStopId: stop.id, toInstallerId: bobId, toDate: tuesday, position: 0 }).expect(200);
    expect((res.body.dayPlans as EditPlan[]).map((p) => `${p.installerId === annId ? 'ann' : 'bob'} ${p.date} ${p.status}`).sort()).toEqual([
      `ann ${monday} DRAFT`,
      `bob ${tuesday} DRAFT`,
    ]);
    const bobs = await planOf(bobId, tuesday);
    expect(order(bobs)).toEqual([job.a]);
    expect(bobs!.stops.map((x) => x.type)).toEqual(['START', 'WAREHOUSE', 'JOB', 'END']);
    expect(order(await planOf(annId, monday))).toEqual([job.c, job.b]);

    // Taken out: its plan is empty now and goes; the job is to be planned again.
    const out = await t.http().delete(`/api/planning/stops/${stopOf(bobs, job.a).id}`).set('Cookie', planner).expect(200);
    expect(out.body).toEqual({ dayPlans: [], removedDayPlanIds: [bobs!.id], warnings: [] });
    expect(await planOf(bobId, tuesday)).toBeUndefined();
    expect(await t.db.select().from(s.routeStopJobs).where(eq(s.routeStopJobs.jobId, job.a))).toEqual([]);
    expect(await phaseOf(job.a)).toBe('REQUESTED');
  });

  it('warns about a day that runs too long, and saves it when forced', async () => {
    const before = await planOf(annId, monday);
    const res = await move({ jobIds: [job.long], toInstallerId: annId, toDate: monday, position: 2 }).expect(409);
    const warnings = res.body.warnings as Warning[];
    expect(warnings.map((w) => w.code)).toEqual(['DAY_TOO_LONG']);
    expect(warnings[0]).toMatchObject({ installerId: annId, date: monday, minutesLate: expect.any(Number) });
    expect(await planOf(annId, monday)).toEqual(before);

    const forced = await move({ jobIds: [job.long], toInstallerId: annId, toDate: monday, position: 2, force: true }).expect(200);
    expect((forced.body.warnings as Warning[]).map((w) => w.code)).toEqual(['DAY_TOO_LONG']);
    const after = await planOf(annId, monday);
    expect(order(after)).toEqual([job.c, job.b, job.long]);
    // The plan keeps its warnings, for after a reload.
    expect(after!.warnings).toEqual([{ code: 'DAY_TOO_LONG', minutesLate: warnings[0].minutesLate }]);
  });

  it('changes a published plan only when forced, and records what changed', async () => {
    const plan = (await planOf(annId, monday))!;
    await t.http().post(`/api/day-plans/${plan.id}/publish`).set('Cookie', planner).expect(200);
    expect(await phaseOf(job.b)).toBe('PLANNED');
    const stop = stopOf(plan, job.b);

    const refused = await move({ routeStopId: stop.id, toInstallerId: bobId, toDate: wednesday, position: 0 }).expect(409);
    expect(refused.body.warnings).toEqual([{ code: 'PUBLISHED_PLAN', plans: [{ installerId: annId, date: monday, dayPlanId: plan.id }, { installerId: bobId, date: wednesday, dayPlanId: null }] }]);
    expect(await t.db.select().from(s.dayPlanChanges)).toEqual([]);

    // From a published plan into a new one: published too, and the job stays planned, for Bob now.
    events.length = 0;
    const res = await move({ routeStopId: stop.id, toInstallerId: bobId, toDate: wednesday, position: 0, force: true }).expect(200);
    const bobs = (res.body.dayPlans as EditPlan[]).find((p) => p.installerId === bobId)!;
    expect(bobs).toMatchObject({ date: wednesday, status: 'PUBLISHED' });
    expect(await phaseOf(job.b)).toBe('PLANNED');
    expect(await jobRow(job.b)).toMatchObject({ assignedInstallerId: bobId, plannedDate: wednesday });

    const changes = await t.db.select().from(s.dayPlanChanges);
    expect(changes.map((c) => `${c.installerId === annId ? 'ann' : 'bob'} ${c.kind} ${c.jobIds.join('+')}`).sort()).toEqual([
      `ann STOP_REMOVED ${job.b}`,
      `ann STOP_RESCHEDULED ${job.long}`, // moved up a place, and earlier
      `bob STOP_ADDED ${job.b}`,
    ]);
    expect((await planOf(annId, monday))!.changedAt).not.toBeNull();
    expect(events.map((e) => `${e.installerId === annId ? 'ann' : 'bob'} ${e.date} ${e.changes.length}`).sort()).toEqual([`ann ${monday} 2`, `bob ${wednesday} 1`]);

    // Taken out of a published plan: the job is to be planned again, and its empty plan goes.
    await t.http().delete(`/api/planning/stops/${stopOf(bobs, job.b).id}`).set('Cookie', planner).expect(409);
    await t.http().delete(`/api/planning/stops/${stopOf(bobs, job.b).id}?force=true`).set('Cookie', planner).expect(200);
    expect(await phaseOf(job.b)).toBe('REQUESTED');
    expect(await jobRow(job.b)).toMatchObject({ assignedInstallerId: null, plannedDate: null });
    const removed = await t.db.select().from(s.dayPlanChanges).where(eq(s.dayPlanChanges.installerId, bobId));
    expect(removed.map((c) => `${c.kind} ${c.dayPlanId}`).sort()).toEqual(['STOP_ADDED null', 'STOP_REMOVED null']);

    // Planned by hand into a published plan: planned and assigned straight away.
    await move({ jobIds: [job.b], toInstallerId: annId, toDate: monday, position: 0, force: true }).expect(200);
    expect(await phaseOf(job.b)).toBe('PLANNED');
    expect(await jobRow(job.b)).toMatchObject({ assignedInstallerId: annId, plannedDate: monday });
  });

  it('refuses to move a stop whose work has started', async () => {
    await t.http().post(`/api/jobs/${job.c}/status`).set('Cookie', ann).send({ toStatusId: ref('job-statuses', 'IN_PROGRESS') }).expect(200);
    const stop = stopOf(await planOf(annId, monday), job.c);
    await move({ routeStopId: stop.id, toInstallerId: annId, toDate: tuesday, position: 0, force: true }).expect(409);
    await t.http().delete(`/api/planning/stops/${stop.id}?force=true`).set('Cookie', planner).expect(409);

    // Nor in front of it.
    const other = stopOf(await planOf(annId, monday), job.long);
    await move({ routeStopId: other.id, toInstallerId: annId, toDate: monday, position: 0, force: true }).expect(409);
    await move({ routeStopId: other.id, toInstallerId: annId, toDate: monday, position: 2, force: true }).expect(200);
  });

  describe('what the installer has seen', () => {
    type Unseen = { kind: string; routeStopId: string; jobIds: string[]; project: { street: string; houseNumber: string } | null; plannedArrival: string | null };
    type SeenPlan = EditPlan & { installerSeenAt: string | null; unseenChanges: Unseen[] };
    const mine = async (cookie: string) =>
      ((await t.http().get(`/api/day-plans?from=${monday}&to=${monday}`).set('Cookie', cookie).expect(200)).body as SeenPlan[])[0];

    it('flags a change to a published plan until the installer has seen it', async () => {
      // Ann's Monday was changed above and she hasn't looked yet.
      const before = await mine(ann);
      expect(before.installerSeenAt).toBeNull();
      expect(before.unseenChanges.length).toBeGreaterThan(0);

      const seen = await t.http().post(`/api/day-plans/${before.id}/seen`).set('Cookie', ann).expect(200);
      expect((seen.body as SeenPlan).unseenChanges).toEqual([]);
      expect((seen.body as SeenPlan).installerSeenAt).not.toBeNull();
      expect((await mine(ann)).unseenChanges).toEqual([]);

      // The planner takes a stop out: Ann's plan is unseen again, with what changed.
      const gone = stopOf(before, job.long);
      await t.http().delete(`/api/planning/stops/${gone.id}?force=true`).set('Cookie', planner).expect(200);
      const after = await mine(ann);
      expect(after.unseenChanges).toEqual([
        expect.objectContaining({ kind: 'STOP_REMOVED', routeStopId: gone.id, jobIds: [job.long], plannedArrival: null, project: expect.objectContaining({ street: 'Kerkstraat', houseNumber: '51.01' }) }),
      ]);
      // The planner sees it too: changed after Ann last looked.
      const planners = await mine(planner);
      expect(planners.unseenChanges).toHaveLength(1);
      expect(Date.parse(planners.changedAt!)).toBeGreaterThan(Date.parse(planners.installerSeenAt!));

      await t.http().post(`/api/day-plans/${after.id}/seen`).set('Cookie', ann).expect(200);
      expect((await mine(ann)).unseenChanges).toEqual([]);
    });

    it('lets only the plan’s own installer confirm it', async () => {
      const plan = await mine(planner);
      const bob = await t.signIn('bob@immoboost.be', pw);
      await t.http().post(`/api/day-plans/${plan.id}/seen`).set('Cookie', bob).expect(404);
      for (const cookie of [planner, agent, immoAdmin]) await t.http().post(`/api/day-plans/${plan.id}/seen`).set('Cookie', cookie).expect(403);
      expect((await mine(planner)).installerSeenAt).toBe(plan.installerSeenAt);
    });
  });
});
