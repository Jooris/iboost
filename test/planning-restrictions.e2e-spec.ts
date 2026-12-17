import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { addDays, isoWeekday } from '../src/planning/zoned-time.js';
import { localDate } from '../src/workflow/working-days.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };
type Stop = { id: string; type: string; plannedArrival: string; plannedDeparture: string; jobs: { id: string }[] };
type Plan = { id: string; installerId: string; date: string; status: string; warnings: { code: string; jobId?: string }[]; stops: Stop[] };

const WEEKDAYS = [1, 2, 3, 4, 5];
/** HH:MM in Brussels, the app's time zone. */
const localClock = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

describe('Planning restrictions of a project (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let planner: string, ann: string, agent: string, otherAgent: string;
  let annId: string;
  let ref: (list: string, code: string) => string;
  const project: Record<string, string> = {};
  const job: Record<string, string> = {};

  // Next week, Monday to Friday.
  const today = localDate(new Date(), 'Europe/Brussels');
  const monday = addDays(today, 8 - isoWeekday(today));
  const wednesday = addDays(monday, 2);
  const friday = addDays(monday, 4);

  const restrict = (projectId: string, planningRestriction: unknown, cookie = agent) =>
    t.http().put(`/api/projects/${projectId}/planning-restriction`).set('Cookie', cookie).send({ planningRestriction });
  const plans = async () => (await t.http().get(`/api/day-plans?from=${monday}&to=${friday}`).set('Cookie', planner).expect(200)).body as Plan[];
  const stopOf = (p: Plan[], jobId: string) => {
    const plan = p.find((x) => x.stops.some((st) => st.jobs.some((j) => j.id === jobId)))!;
    return { plan, stop: plan.stops.find((st) => st.jobs.some((j) => j.id === jobId))! };
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.db.delete(s.publicHolidays);
    await t.db.update(s.settings).set({ value: 1 }).where(eq(s.settings.key, 'planningTimeLimitSeconds'));
    const [company] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' }).returning();
    const [other] = await t.db.insert(s.immoCompanies).values({ name: 'Immo B', street: 'Meir', houseNumber: '2', postalCode: '2000', city: 'Antwerpen' }).returning();
    const admin = await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    annId = (await t.createUser('INSTALLER', { email: 'ann@immoboost.be', password: pw })).id;
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: company.id, password: pw });
    await t.createUser('IMMO_AGENT', { email: 'agent@b.be', immoCompanyId: other.id, password: pw });
    const adminCookie = await t.signIn(admin.email, pw);
    [planner, ann, agent, otherAgent] = await Promise.all(['planner@immoboost.be', 'ann@immoboost.be', 'agent@a.be', 'agent@b.be'].map((e) => t.signIn(e, pw)));
    const config = (await t.http().get('/api/config').set('Cookie', adminCookie)).body as Config;
    ref = (list, code) => config.lists[list].find((r) => r.code === code)!.id;

    await t
      .http()
      .post('/api/vans')
      .set('Cookie', adminCookie)
      .send({ licensePlate: '1-ANN-001', installerId: annId, street: 'Dok', houseNumber: '5', postalCode: '9000', city: 'Gent', location: { lat: 51.05, lng: 3.72 }, capacityLiters: 3000, maxPayloadKg: 800 })
      .expect(201);
    const jobAt = async (name: string, lat: number, planningRestriction?: unknown) => {
      const res = await t
        .http()
        .post('/api/projects')
        .set('Cookie', agent)
        .send({
          street: 'Kerkstraat',
          houseNumber: String(lat),
          postalCode: '9000',
          city: 'Gent',
          location: { lat, lng: 3.7 },
          purposeId: ref('purposes', 'FOR_SALE'),
          realEstateTypeId: ref('real-estate-types', 'HOUSE'),
          ...(planningRestriction !== undefined && { planningRestriction }),
        })
        .expect(201);
      project[name] = res.body.id;
      // A billboard without installation materials.
      await t.http().post(`/api/projects/${res.body.id}/advertisements`).set('Cookie', agent).send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: await t.billboard(res.body.immoCompanyId) }).expect(201);
      job[name] = (await t.http().get(`/api/projects/${res.body.id}`).set('Cookie', agent)).body.jobs[0].id as string;
    };
    // Set when the project is requested: Wednesday afternoons only.
    await jobAt('wednesday', 51.04, [{ weekdays: [3], from: '12:00', to: null }]);
    await jobAt('morning', 51.03);
    await jobAt('free', 51.035);
    await t.db.update(s.jobs).set({ deadline: friday, estimatedMinutes: 30 }).where(inArray(s.jobs.id, Object.values(job)));
    // The billboards are in the van already: no warehouse stops either.
    const [van] = await t.db.select().from(s.vans).where(eq(s.vans.installerId, annId));
    const [vanLocation] = await t.db.insert(s.stockLocations).values({ type: 'VAN', vanId: van.id }).onConflictDoNothing().returning();
    const locationId = vanLocation?.id ?? (await t.db.select().from(s.stockLocations).where(eq(s.stockLocations.vanId, van.id)))[0].id;
    await t.db.insert(s.stockLevels).values({ locationId, itemId: await t.billboard(company.id), quantity: 10 });
  }, 60_000);
  afterAll(() => t.close());

  it('lets the requester and the office set it, not the installer or another company', async () => {
    const created = (await t.http().get(`/api/projects/${project.wednesday}`).set('Cookie', agent).expect(200)).body;
    expect(created.planningRestriction).toEqual([{ weekdays: [3], from: '12:00', to: null }]);

    // Weekday mornings, until 09:00.
    const res = await restrict(project.morning, [{ weekdays: [5, 1, 2, 3, 4, 1], from: null, to: '09:00' }]).expect(200);
    expect(res.body.planningRestriction).toEqual([{ weekdays: WEEKDAYS, from: null, to: '09:00' }]);
    await restrict(project.morning, [{ weekdays: WEEKDAYS, from: null, to: '09:00' }], planner).expect(200);

    await restrict(project.morning, [{ weekdays: [1], from: '13:00', to: '12:00' }]).expect(400);
    await restrict(project.morning, [{ weekdays: [], from: null, to: null }]).expect(400);
    await restrict(project.morning, null, ann).expect(403);
    await restrict(project.morning, null, otherAgent).expect(404);

    // No rules is no restriction.
    expect((await restrict(project.free, []).expect(200)).body.planningRestriction).toBeNull();
    // The planner sees it on the job list.
    const list = (await t.http().get('/api/jobs?phases=REQUESTED').set('Cookie', planner).expect(200)).body.items as { id: string; planningRestriction: unknown }[];
    expect(list.find((j) => j.id === job.wednesday)?.planningRestriction).toEqual([{ weekdays: [3], from: '12:00', to: null }]);
  });

  it('is always kept by the automated planning', async () => {
    const run = await t.http().post('/api/planning/runs').set('Cookie', planner).send({ from: monday, to: friday }).expect(200);
    expect(run.body.unplanned).toEqual([]);
    const all = await plans();

    const wed = stopOf(all, job.wednesday);
    expect(wed.plan.date).toBe(wednesday);
    expect(localClock(wed.stop.plannedArrival) >= '12:00').toBe(true);
    const morning = stopOf(all, job.morning);
    expect(localClock(morning.stop.plannedDeparture) <= '09:00').toBe(true);

    // A restriction that allows none of the days: left unplanned, with that reason.
    await restrict(project.wednesday, [{ weekdays: [6, 7], from: null, to: null }]).expect(200);
    const weekend = await t.http().post('/api/planning/runs').set('Cookie', planner).send({ from: monday, to: friday }).expect(200);
    expect(weekend.body.unplanned).toEqual([{ jobId: job.wednesday, reason: 'RESTRICTION' }]);
    await restrict(project.wednesday, [{ weekdays: [3], from: '12:00', to: null }]).expect(200);
    for (const p of await plans()) await t.http().delete(`/api/day-plans/${p.id}`).set('Cookie', planner).expect(204);
  }, 30_000);

  it('warns the planner who plans by hand outside it, and saves it when they insist', async () => {
    const move = { jobIds: [job.wednesday], toInstallerId: annId, toDate: monday, position: 0 };
    const refused = await t.http().post('/api/planning/moves').set('Cookie', planner).send(move).expect(409);
    expect(refused.body.warnings).toContainEqual(expect.objectContaining({ code: 'RESTRICTION', jobId: job.wednesday, date: monday }));
    expect(await plans()).toEqual([]);

    const forced = await t.http().post('/api/planning/moves').set('Cookie', planner).send({ ...move, force: true }).expect(200);
    expect(forced.body.dayPlans[0].warnings).toContainEqual({ code: 'RESTRICTION', jobId: job.wednesday });

    // The accepted exception isn't asked about again for other changes to that day.
    const next = await t.http().post('/api/planning/moves').set('Cookie', planner).send({ jobIds: [job.free], toInstallerId: annId, toDate: monday, position: 1 }).expect(200);
    expect(next.body.warnings).toEqual([]);
    await t.http().delete(`/api/planning/stops/${stopOf(await plans(), job.wednesday).stop.id}`).set('Cookie', planner).expect(200);
  });

  it('can never be bypassed by the installer', async () => {
    // Monday: the morning job first, then the free one; published to Ann.
    await t.http().post('/api/planning/moves').set('Cookie', planner).send({ jobIds: [job.morning], toInstallerId: annId, toDate: monday, position: 0 }).expect(200);
    const [plan] = await plans();
    await t.http().post(`/api/day-plans/${plan.id}/publish`).set('Cookie', planner).expect(200);

    // Work the project doesn't allow on Monday isn't suggested, and can't be taken in.
    const suggestions = (await t.http().get(`/api/day-plans/${plan.id}/suggestions`).set('Cookie', ann).expect(200)).body as { projectId: string }[];
    expect(suggestions.map((x) => x.projectId)).not.toContain(project.wednesday);
    const taken = await t.http().post(`/api/day-plans/${plan.id}/moves`).set('Cookie', ann).send({ jobIds: [job.wednesday], force: true }).expect(409);
    expect(taken.body.warnings).toBeUndefined();

    // Moving the morning job past 09:00, or a break before it that pushes it out: refused too.
    const morningStop = stopOf([plan], job.morning).stop;
    await t.http().post(`/api/day-plans/${plan.id}/moves`).set('Cookie', ann).send({ routeStopId: morningStop.id, position: 1, force: true }).expect(409);
    await t.http().post(`/api/day-plans/${plan.id}/breaks`).set('Cookie', ann).send({ afterStopId: null, minutes: 60 }).expect(409);

    const after = (await plans())[0];
    expect(after.stops.filter((x) => x.type === 'JOB').map((x) => x.jobs[0].id)).toEqual([job.morning, job.free]);
    const [row] = await t.db.select({ plannedDate: s.jobs.plannedDate }).from(s.jobs).where(eq(s.jobs.id, job.wednesday));
    expect(row.plannedDate).toBeNull();
  });
});
