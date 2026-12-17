import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };

describe('Projects, advertisements and jobs (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let agentA: string, agentB: string, planner: string, installer: string;
  let installerId: string;
  /** Reference ids by list and code, from GET /api/config. */
  let ref: (list: string, code: string) => string;
  let status: (code: string) => string;
  let panelId: string, concreteId: string, drillId: string, stickerId: string, methodId: string;
  let projectId: string, adId: string;

  const jobsOf = async (cookie: string) =>
    (await t.http().get(`/api/projects/${projectId}`).set('Cookie', cookie).expect(200)).body.jobs as {
      id: string;
      typeId: string;
      statusId: string;
      deadline: string;
      dependsOnJobId: string | null;
    }[];

  const jobOfType = async (code: string) => {
    const all = await jobsOf(agentA);
    return all.filter((j) => j.typeId === ref('job-types', code)).at(-1)!;
  };

  /** Plans a job for the installer and walks it to Finished with a photo, as on site. */
  const execute = async (jobId: string) => {
    await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', planner).send({ toStatusId: status('PLANNED') }).expect(200);
    await t.db.update(s.jobs).set({ assignedInstallerId: installerId, plannedDate: '2026-12-08' }).where(eq(s.jobs.id, jobId));
    await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', installer).send({ toStatusId: status('IN_PROGRESS') }).expect(200);
    await t.db.insert(s.jobPhotos).values({ jobId, storageKey: `p/${jobId}.jpg`, contentType: 'image/jpeg', uploadedById: installerId });
    await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', installer).send({ toStatusId: status('FINISHED') }).expect(200);
  };

  beforeAll(async () => {
    t = await createTestApp();
    const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };
    const [a] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', ...address }).returning();
    const [b] = await t.db.insert(s.immoCompanies).values({ name: 'Immo B', ...address }).returning();
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: a.id, password: pw });
    await t.createUser('IMMO_AGENT', { email: 'agent@b.be', immoCompanyId: b.id, password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    installerId = (await t.createUser('INSTALLER', { email: 'installer@immoboost.be', password: pw })).id;
    [agentA, agentB, planner, installer] = await Promise.all(
      ['agent@a.be', 'agent@b.be', 'planner@immoboost.be', 'installer@immoboost.be'].map((e) => t.signIn(e, pw)),
    );

    const config = (await t.http().get('/api/config').set('Cookie', planner).expect(200)).body as Config;
    ref = (list, code) => config.lists[list].find((r) => r.code === code)!.id;
    status = (code) => ref('job-statuses', code);

    // A small catalog: company A's panel and sticker, generic concrete, a drill; one billboard method.
    const item = async (values: Partial<typeof s.items.$inferInsert> & { sku: string; kind: 'MATERIAL' | 'TOOL' }) =>
      (await t.db.insert(s.items).values({ name: values.sku, ...values }).returning())[0].id;
    panelId = await item({ sku: 'A-PANEL-SALE', kind: 'MATERIAL', isBillboard: true, immoCompanyId: a.id, volumeLiters: 40 });
    stickerId = await item({ sku: 'A-STICKER-SOLD-NL', kind: 'MATERIAL', immoCompanyId: a.id, isSignedSticker: true, purposeId: ref('purposes', 'FOR_SALE'), locale: 'nl' });
    concreteId = await item({ sku: 'CONCRETE-BLOCK', kind: 'MATERIAL', weightKg: 25 });
    drillId = await item({ sku: 'DRILL', kind: 'TOOL' });
    const [method] = await t.db
      .insert(s.installationMethods)
      .values({
        code: 'BILLBOARD_ON_BLOCKS',
        label: { nl: 'Op betonblokken', fr: 'Sur blocs', en: 'On concrete blocks' },
        advertisementTypeId: ref('advertisement-types', 'BILLBOARD'),
        installMinutes: 45,
        removeMinutes: 30,
        serviceMinutes: 20,
      })
      .returning();
    methodId = method.id;
    await t.db.insert(s.methodItems).values([
      { methodId, itemId: concreteId, quantity: 2, returnedOnRemoval: true },
      { methodId, itemId: drillId, quantity: 1 },
    ]);
  }, 60_000);
  afterAll(() => t.close());

  it('lets an agent create a project for their own company', async () => {
    const res = await t
      .http()
      .post('/api/projects')
      .set('Cookie', agentA)
      .send({
        street: 'Kerkstraat',
        houseNumber: '12',
        postalCode: '9000',
        city: 'Gent',
        location: { lat: 51.0543, lng: 3.7174 },
        reference: 'REF-001',
        purposeId: ref('purposes', 'FOR_SALE'),
        realEstateTypeId: ref('real-estate-types', 'HOUSE'),
        immoCompanyId: '00000000-0000-4000-8000-000000000000', // ignored for immo users
      })
      .expect(201);
    projectId = res.body.id;
    expect(res.body).toMatchObject({
      phase: 'OPEN',
      urgencyId: ref('urgencies', 'NORMAL'),
      location: { lat: 51.0543, lng: 3.7174 },
      advertisements: [],
    });
  });

  it('keeps other companies out', async () => {
    await t.http().get(`/api/projects/${projectId}`).set('Cookie', agentB).expect(404);
    const list = await t.http().get('/api/projects').set('Cookie', agentB).expect(200);
    expect(list.body.items).toEqual([]);
    await t.http().get('/api/projects').set('Cookie', installer).expect(403);
  });

  it('requests an installation with deadline, duration and materials', async () => {
    const res = await t
      .http()
      .post(`/api/projects/${projectId}/advertisements`)
      .set('Cookie', agentA)
      .send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: panelId, methodId })
      .expect(201);
    adId = res.body.advertisements[0].id;
    expect(res.body.advertisements[0]).toMatchObject({ stateId: ref('advertisement-states', 'REQUESTED'), urgencyId: ref('urgencies', 'NORMAL') });

    const install = await jobOfType('INSTALL');
    const job = (await t.http().get(`/api/jobs/${install.id}`).set('Cookie', planner).expect(200)).body;
    expect(job).toMatchObject({ phase: 'REQUESTED', estimatedMinutes: 45, effect: 'INSTALL', address: { city: 'Gent' } });
    expect(job.deadline > job.createdAt.slice(0, 10)).toBe(true);
    const lines = job.items.map((i: { sku: string; direction: string; quantity: number }) => `${i.direction} ${i.quantity} ${i.sku}`).sort();
    expect(lines).toEqual(['OUT 1 A-PANEL-SALE', 'OUT 1 DRILL', 'OUT 2 CONCRETE-BLOCK']);
  });

  it("refuses another company's billboard", async () => {
    const [b] = await t.db.select().from(s.immoCompanies).where(eq(s.immoCompanies.name, 'Immo B'));
    const [bPanel] = await t.db.insert(s.items).values({ sku: 'B-PANEL', name: 'B panel', kind: 'MATERIAL', isBillboard: true, immoCompanyId: b.id }).returning();
    await t
      .http()
      .post(`/api/projects/${projectId}/advertisements`)
      .set('Cookie', agentA)
      .send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: bPanel.id })
      .expect(400);
  });

  it('shows the planner the open jobs, and agents only theirs', async () => {
    const forPlanner = (await t.http().get('/api/jobs').set('Cookie', planner).expect(200)).body.items;
    expect(forPlanner).toHaveLength(1);
    expect(forPlanner[0].location).toEqual({ lat: 51.0543, lng: 3.7174 });
    expect((await t.http().get('/api/jobs').set('Cookie', agentB).expect(200)).body.items).toEqual([]);
    expect((await t.http().get('/api/jobs').set('Cookie', installer).expect(200)).body.items).toEqual([]); // nothing assigned yet
  });

  it('lets only the configured roles move a job', async () => {
    const install = await jobOfType('INSTALL');
    await t.http().post(`/api/jobs/${install.id}/status`).set('Cookie', agentA).send({ toStatusId: status('PLANNED') }).expect(409);
    const next = (await t.http().get(`/api/jobs/${install.id}/next-statuses`).set('Cookie', planner).expect(200)).body;
    expect(next.map((n: { toStatusId: string }) => n.toStatusId).sort()).toEqual([status('CANCELLED'), status('PLANNED')].sort());
  });

  it('puts the billboard on site when the installer finishes', async () => {
    await execute((await jobOfType('INSTALL')).id);
    const project = (await t.http().get(`/api/projects/${projectId}`).set('Cookie', agentA)).body;
    expect(project.advertisements[0].stateId).toBe(ref('advertisement-states', 'ACTIVE'));
  });

  it('lets the agent request a repair once', async () => {
    const body = { jobTypeId: ref('job-types', 'REPAIR'), description: 'Blown over by the wind' };
    await t.http().post(`/api/advertisements/${adId}/requests`).set('Cookie', agentA).send(body).expect(201);
    await t.http().post(`/api/advertisements/${adId}/requests`).set('Cookie', agentA).send(body).expect(409);
    await t
      .http()
      .post(`/api/advertisements/${adId}/requests`)
      .set('Cookie', agentA)
      .send({ jobTypeId: ref('job-types', 'REMOVE'), description: 'x' })
      .expect(409); // not customer-requestable
    const repair = await jobOfType('REPAIR');
    const job = (await t.http().get(`/api/jobs/${repair.id}`).set('Cookie', planner)).body;
    expect(job.estimatedMinutes).toBe(20);
    expect(job.items.map((i: { sku: string }) => i.sku)).toEqual(['DRILL']);
  });

  it('stickers the billboard when the sale is signed', async () => {
    const res = await t.http().post(`/api/projects/${projectId}/sign`).set('Cookie', agentA).expect(200);
    expect(res.body.phase).toBe('SIGNED');
    const sticker = await jobOfType('STICKER');
    const job = (await t.http().get(`/api/jobs/${sticker.id}`).set('Cookie', planner)).body;
    expect(job.estimatedMinutes).toBe(15);
    expect(job.items).toMatchObject([{ itemId: stickerId, direction: 'OUT', quantity: 1 }]);
    await t.http().post(`/api/projects/${projectId}/sign`).set('Cookie', agentA).expect(409);
  });

  it('removes everything when the project is closed, then closes it', async () => {
    const res = await t.http().post(`/api/projects/${projectId}/close`).set('Cookie', agentA).expect(200);
    expect(res.body.phase).toBe('CLOSING');
    const jobs = await jobsOf(agentA);
    expect((await jobOfType('REPAIR')).statusId).toBe(status('CANCELLED'));
    expect((await jobOfType('STICKER')).statusId).toBe(status('CANCELLED'));

    const removal = await jobOfType('REMOVE');
    expect(jobs).toContainEqual(expect.objectContaining({ id: removal.id, statusId: status('REQUESTED') }));
    const job = (await t.http().get(`/api/jobs/${removal.id}`).set('Cookie', planner)).body;
    const lines = job.items.map((i: { sku: string; direction: string; quantity: number }) => `${i.direction} ${i.quantity} ${i.sku}`).sort();
    expect(lines).toEqual(['IN 1 A-PANEL-SALE', 'IN 2 CONCRETE-BLOCK', 'OUT 1 DRILL']);

    await execute(removal.id);
    const closed = (await t.http().get(`/api/projects/${projectId}`).set('Cookie', agentA)).body;
    expect(closed.phase).toBe('CLOSED');
    expect(closed.advertisements[0].stateId).toBe(ref('advertisement-states', 'REMOVED'));
  });

  it('finds closed projects with the filter', async () => {
    expect((await t.http().get('/api/projects').set('Cookie', agentA)).body.items).toEqual([]);
    const closed = (await t.http().get('/api/projects?state=closed&q=kerk').set('Cookie', agentA).expect(200)).body.items;
    expect(closed.map((p: { reference: string }) => p.reference)).toEqual(['REF-001']);
  });

  it('pages through projects', async () => {
    for (let i = 0; i < 3; i++) {
      await t
        .http()
        .post('/api/projects')
        .set('Cookie', agentA)
        .send({ street: 'Veldstraat', houseNumber: `${i}`, postalCode: '9000', city: 'Gent', purposeId: ref('purposes', 'FOR_RENT'), realEstateTypeId: ref('real-estate-types', 'APARTMENT') })
        .expect(201);
    }
    const first = (await t.http().get('/api/projects?limit=2').set('Cookie', agentA).expect(200)).body;
    expect(first.items).toHaveLength(2);
    const second = (await t.http().get(`/api/projects?limit=2&cursor=${first.nextCursor}`).set('Cookie', agentA).expect(200)).body;
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map((p: { id: string }) => p.id)).size).toBe(3);
  });

  describe('filtering on immo companies', () => {
    let a: string, b: string, c: string;
    const companiesOf = (items: { immoCompanyName: string }[]) => [...new Set(items.map((p) => p.immoCompanyName))].sort();

    beforeAll(async () => {
      const ids = Object.fromEntries((await t.db.select().from(s.immoCompanies)).map((r) => [r.name, r.id]));
      [a, b] = [ids['Immo A'], ids['Immo B']];
      const [third] = await t.db
        .insert(s.immoCompanies)
        .values({ name: 'Immo C', street: 'Meir', houseNumber: '2', postalCode: '2000', city: 'Antwerpen' })
        .returning();
      c = third.id;
      await t.createUser('IMMO_AGENT', { email: 'agent@c.be', immoCompanyId: c, password: pw });
      const agentC = await t.signIn('agent@c.be', pw);
      const body = { street: 'Lange Lozanastraat', houseNumber: '1', postalCode: '2018', city: 'Antwerpen', purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') };
      await t.http().post('/api/projects').set('Cookie', agentB).send(body).expect(201);
      await t.http().post('/api/projects').set('Cookie', agentC).send(body).expect(201);
    });

    it('gives the office the projects of the chosen companies together, with their names', async () => {
      const all = (await t.http().get('/api/projects?state=all').set('Cookie', planner).expect(200)).body.items;
      expect(companiesOf(all)).toEqual(['Immo A', 'Immo B', 'Immo C']);
      const two = (await t.http().get(`/api/projects?state=all&immoCompanyIds=${a},${c}`).set('Cookie', planner).expect(200)).body.items;
      expect(companiesOf(two)).toEqual(['Immo A', 'Immo C']);
      const one = (await t.http().get(`/api/projects?state=all&immoCompanyId=${b}`).set('Cookie', planner).expect(200)).body.items;
      expect(companiesOf(one)).toEqual(['Immo B']);
    });

    it("keeps an immo user to their own company, even when they ask for another's", async () => {
      const other = (await t.http().get(`/api/projects?state=all&immoCompanyIds=${b}`).set('Cookie', agentA).expect(200)).body.items;
      expect(other).toEqual([]);
      const both = (await t.http().get(`/api/projects?state=all&immoCompanyIds=${a},${b}`).set('Cookie', agentA).expect(200)).body.items;
      expect(both.length).toBeGreaterThan(0);
      expect(companiesOf(both)).toEqual(['Immo A']);
    });

    it('refuses an id that is not a uuid', async () => {
      await t.http().get(`/api/projects?immoCompanyIds=${a},nope`).set('Cookie', planner).expect(400);
    });
  });
});
