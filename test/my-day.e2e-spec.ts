import { EventEmitter2 } from '@nestjs/event-emitter';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { DayPlanChanged, DayPlanClosed } from '../src/planning/day-plan-changed.event.js';
import { addDays } from '../src/planning/zoned-time.js';
import { localDate } from '../src/workflow/working-days.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };
type Stop = { id: string; type: string; breakId: string | null; plannedArrival: string; plannedDeparture: string; jobs: { id: string; phase: string }[] };
type Plan = { id: string; installerId: string; date: string; status: string; breaks: { id: string; afterStopId: string | null; minutes: number }[]; stops: Stop[] };

describe('My day: the installer changes and closes their own day (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let planner: string, ann: string, bob: string, agent: string;
  let annId: string;
  let ref: (list: string, code: string) => string;
  const job: Record<string, string> = {};
  const changed: DayPlanChanged[] = [];
  const closed: DayPlanClosed[] = [];
  // Today in the app's time zone: the installer's day is today.
  const today = localDate(new Date(), 'Europe/Brussels');

  const plan = async (cookie = planner) => ((await t.http().get(`/api/day-plans?from=${today}&to=${today}`).set('Cookie', cookie).expect(200)).body as Plan[])[0];
  const visits = (p: Plan) => p.stops.filter((x) => x.type === 'JOB');
  const order = (p: Plan) => visits(p).map((x) => x.jobs.map((j) => j.id).join('+'));
  const stopOf = (p: Plan, jobId: string) => p.stops.find((x) => x.jobs.some((j) => j.id === jobId))!;
  const jobRow = async (id: string) =>
    (
      await t.db
        .select({ phase: s.jobStatuses.phase, assignedInstallerId: s.jobs.assignedInstallerId, returnedFromDate: s.jobs.returnedFromDate })
        .from(s.jobs)
        .innerJoin(s.jobStatuses, eq(s.jobStatuses.id, s.jobs.statusId))
        .where(eq(s.jobs.id, id))
    )[0];

  beforeAll(async () => {
    t = await createTestApp();
    const events = t.app.get(EventEmitter2);
    events.on(DayPlanChanged.event, (e: DayPlanChanged) => changed.push(e));
    events.on(DayPlanClosed.event, (e: DayPlanClosed) => closed.push(e));
    await t.db.delete(s.publicHolidays);
    const [company] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' }).returning();
    const admin = await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    annId = (await t.createUser('INSTALLER', { email: 'ann@immoboost.be', password: pw })).id;
    await t.createUser('INSTALLER', { email: 'bob@immoboost.be', password: pw });
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: company.id, password: pw });
    const adminCookie = await t.signIn(admin.email, pw);
    [planner, ann, bob, agent] = await Promise.all(['planner@immoboost.be', 'ann@immoboost.be', 'bob@immoboost.be', 'agent@a.be'].map((e) => t.signIn(e, pw)));
    const config = (await t.http().get('/api/config').set('Cookie', adminCookie)).body as Config;
    ref = (list, code) => config.lists[list].find((r) => r.code === code)!.id;

    const place = { street: 'Dok', houseNumber: '5', postalCode: '9000', city: 'Gent' };
    await t
      .http()
      .post('/api/vans')
      .set('Cookie', adminCookie)
      .send({ licensePlate: '1-ANN-001', installerId: annId, ...place, location: { lat: 51.05, lng: 3.72 }, capacityLiters: 3000, maxPayloadKg: 800 })
      .expect(201);
    const jobAt = async (lat: number, lng = 3.7) => {
      const project = await t
        .http()
        .post('/api/projects')
        .set('Cookie', agent)
        .send({ street: 'Kerkstraat', houseNumber: String(lat), postalCode: '9000', city: 'Gent', location: { lat, lng }, purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') })
        .expect(201);
      // A billboard without materials: no warehouse stops in these tests.
      await t.http().post(`/api/projects/${project.body.id}/advertisements`).set('Cookie', agent).send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: await t.billboard(company.id) }).expect(201);
      return (await t.http().get(`/api/projects/${project.body.id}`).set('Cookie', agent)).body.jobs[0].id as string;
    };
    job.a = await jobAt(51.04);
    job.b = await jobAt(51.03);
    job.near = await jobAt(51.035);
    job.far = await jobAt(50.5, 4.5);
    await t.db.update(s.jobs).set({ deadline: addDays(today, 30), estimatedMinutes: 30 }).where(inArray(s.jobs.id, Object.values(job)));

    // The planner plans a and b for Ann today and publishes the day.
    const move = (body: object) => t.http().post('/api/planning/moves').set('Cookie', planner).send({ ...body, force: true }).expect(200);
    await move({ jobIds: [job.a], toInstallerId: annId, toDate: today, position: 0 });
    const res = await move({ jobIds: [job.b], toInstallerId: annId, toDate: today, position: 1 });
    await t.http().post(`/api/day-plans/${res.body.dayPlans[0].id}/publish`).set('Cookie', planner).expect(200);
    changed.length = 0;
  }, 60_000);
  afterAll(() => t.close());

  it('suggests open work by priority and closeness to the route, with the best place for it', async () => {
    const p = await plan(ann);
    const res = await t.http().get(`/api/day-plans/${p.id}/suggestions`).set('Cookie', ann).expect(200);
    const ids = (res.body as { jobs: { id: string }[] }[]).map((x) => x.jobs[0].id);
    expect(ids).toEqual([job.near, job.far]);
    // Between a (51.04) and b (51.03).
    expect(res.body[0]).toMatchObject({ position: 1, distanceKm: expect.any(Number) });
    // A more urgent job far away comes first only when its priority outweighs the distance.
    await t.db.update(s.jobs).set({ deadline: addDays(today, -3) }).where(eq(s.jobs.id, job.far));
    const urgent = await t.http().get(`/api/day-plans/${p.id}/suggestions`).set('Cookie', ann).expect(200);
    expect(urgent.body[1].jobs[0].id).toBe(job.far);
    await t.db.update(s.jobs).set({ deadline: addDays(today, 30) }).where(eq(s.jobs.id, job.far));

    // Someone else's day: not found; the immo company: not allowed.
    await t.http().get(`/api/day-plans/${p.id}/suggestions`).set('Cookie', bob).expect(404);
    await t.http().get(`/api/day-plans/${p.id}/suggestions`).set('Cookie', agent).expect(403);
  });

  it('takes work from the backlog into the day, where it fits best, and lists it for the planner', async () => {
    const p = await plan(ann);
    const res = await t.http().post(`/api/day-plans/${p.id}/moves`).set('Cookie', ann).send({ jobIds: [job.near], force: true }).expect(200);
    expect(res.body.warnings.some((w: { code: string }) => w.code === 'PUBLISHED_PLAN')).toBe(false);
    expect(order(res.body.dayPlans[0])).toEqual([job.a, job.near, job.b]);
    expect(await jobRow(job.near)).toMatchObject({ phase: 'PLANNED', assignedInstallerId: annId });
    // Not announced to the installer as a planner's change.
    expect(changed).toEqual([]);
    const after = await plan(ann);
    expect((after as Plan & { unseenChanges: unknown[] }).unseenChanges).toEqual([]);

    const changes = (await t.http().get('/api/planning/changes').set('Cookie', planner).expect(200)).body as { kind: string; jobIds: string[]; review: { date: string } }[];
    expect(changes).toMatchObject([{ kind: 'TAKEN_FROM_BACKLOG', jobIds: [job.near], review: { installerId: annId, date: today } }]);
    await t.http().get('/api/planning/changes').set('Cookie', ann).expect(403);
  });

  it('changes the order of the day', async () => {
    const p = await plan(ann);
    const res = await t.http().post(`/api/day-plans/${p.id}/moves`).set('Cookie', ann).send({ routeStopId: stopOf(p, job.b).id, position: 0, force: true }).expect(200);
    expect(order(res.body.dayPlans[0])).toEqual([job.b, job.a, job.near]);
    // Another installer's stop can't be moved through this day.
    await t.http().post(`/api/day-plans/${p.id}/moves`).set('Cookie', bob).send({ routeStopId: stopOf(p, job.b).id, position: 1 }).expect(404);
  });

  it('adds a break after a stop, which moves the rest of the day, and takes it away again', async () => {
    const p = await plan(ann);
    const first = stopOf(p, job.b);
    const second = stopOf(p, job.a);
    const res = await t.http().post(`/api/day-plans/${p.id}/breaks`).set('Cookie', ann).send({ afterStopId: first.id, minutes: 30 }).expect(200);
    const withBreak = res.body.dayPlans[0] as Plan;
    expect(withBreak.stops.map((x) => x.type)).toEqual(['START', 'JOB', 'BREAK', 'JOB', 'JOB', 'END']);
    const pause = withBreak.stops[2];
    expect(pause.breakId).toBe(withBreak.breaks[0].id);
    expect(Date.parse(pause.plannedDeparture) - Date.parse(pause.plannedArrival)).toBe(30 * 60_000);
    expect(Date.parse(stopOf(withBreak, job.a).plannedArrival) - Date.parse(second.plannedArrival)).toBe(30 * 60_000);

    // The break stays after its stop when the order changes.
    const moved = await t.http().post(`/api/day-plans/${p.id}/moves`).set('Cookie', ann).send({ routeStopId: first.id, position: 1, force: true }).expect(200);
    expect((moved.body.dayPlans[0] as Plan).stops.map((x) => x.type === 'JOB' ? x.jobs[0].id : x.type)).toEqual(['START', job.a, job.b, 'BREAK', job.near, 'END']);

    await t.http().post(`/api/day-plans/${p.id}/breaks`).set('Cookie', ann).send({ minutes: 1 }).expect(400);
    const gone = await t.http().delete(`/api/day-plans/${p.id}/breaks/${withBreak.breaks[0].id}`).set('Cookie', ann).expect(200);
    expect((gone.body.dayPlans[0] as Plan).stops.some((x) => x.type === 'BREAK')).toBe(false);
  });

  it('takes a stop out of the day: back to be planned, marked as returned', async () => {
    const p = await plan(ann);
    const res = await t.http().delete(`/api/day-plans/${p.id}/stops/${stopOf(p, job.near).id}`).set('Cookie', ann).expect(200);
    expect(order(res.body.dayPlans[0])).toEqual([job.a, job.b]);
    expect(await jobRow(job.near)).toEqual({ phase: 'REQUESTED', assignedInstallerId: null, returnedFromDate: today });
    const list = (await t.http().get('/api/jobs?phases=REQUESTED').set('Cookie', planner).expect(200)).body.items as { id: string; returnedFromDate: string | null }[];
    expect(list.find((j) => j.id === job.near)?.returnedFromDate).toBe(today);
  });

  it('closes the day: open work goes back to be planned and the planner is told what to review', async () => {
    const p = await plan(ann);
    // Ann starts job a (Planned → In progress is her only move); b stays planned.
    const [start] = (await t.http().get(`/api/jobs/${job.a}/next-statuses`).set('Cookie', ann).expect(200)).body as { toStatusId: string }[];
    await t.http().post(`/api/jobs/${job.a}/status`).set('Cookie', ann).send({ toStatusId: start.toStatusId }).expect(200);
    await t.http().post(`/api/day-plans/${p.id}/close`).set('Cookie', bob).send({}).expect(404);
    const res = await t.http().post(`/api/day-plans/${p.id}/close`).set('Cookie', ann).send({ note: 'Gate was locked' }).expect(200);
    expect(res.body).toMatchObject({ status: 'DONE', returnedJobIds: [job.a, job.b] });
    expect(res.body.closedAt).toEqual(expect.any(String));
    expect(await jobRow(job.b)).toEqual({ phase: 'REQUESTED', assignedInstallerId: null, returnedFromDate: today });
    expect(closed).toMatchObject([{ installerId: annId, date: today, openJobIds: [job.a, job.b] }]);
    expect(closed[0].reviewDate > today).toBe(true);

    // The remark is kept with the job's history.
    const detail = (await t.http().get(`/api/jobs/${job.b}`).set('Cookie', planner).expect(200)).body as { history: { comment: string | null; changedByName: string | null }[] };
    expect(detail.history.at(-1)?.comment).toBe('Gate was locked');
    // With who made each step.
    expect(detail.history.at(-1)).toMatchObject({ changedByName: 'Test INSTALLER', changedByRole: 'INSTALLER' });

    const changes = (await t.http().get('/api/planning/changes').set('Cookie', planner).expect(200)).body as { id: string; kind: string; note: string | null; review: { date: string } }[];
    const notDone = changes.filter((c) => c.kind === 'NOT_COMPLETED');
    expect(notDone).toHaveLength(2);
    expect(notDone[0]).toMatchObject({ note: 'Gate was locked', review: { date: closed[0].reviewDate } });

    // A closed day can't change or close again.
    await t.http().post(`/api/day-plans/${p.id}/close`).set('Cookie', ann).send({}).expect(409);
    await t.http().post(`/api/day-plans/${p.id}/breaks`).set('Cookie', ann).send({ minutes: 15 }).expect(409);

    // Reviewed changes leave the list, and stay in the full one.
    for (const c of changes) await t.http().post(`/api/planning/changes/${c.id}/reviewed`).set('Cookie', planner).expect(204);
    expect((await t.http().get('/api/planning/changes').set('Cookie', planner).expect(200)).body).toEqual([]);
    expect((await t.http().get('/api/planning/changes?all=true').set('Cookie', planner).expect(200)).body).toHaveLength(changes.length);
  });

  it('clears the returned mark once the job is planned again', async () => {
    await t.http().post('/api/planning/moves').set('Cookie', planner).send({ jobIds: [job.near], toInstallerId: annId, toDate: addDays(today, 1), position: 0, force: true }).expect(200);
    const [draft] = (await t.http().get(`/api/day-plans?from=${addDays(today, 1)}&to=${addDays(today, 1)}`).set('Cookie', planner).expect(200)).body as Plan[];
    await t.http().post(`/api/day-plans/${draft.id}/publish`).set('Cookie', planner).expect(200);
    expect((await jobRow(job.near)).returnedFromDate).toBeNull();
  });
});
