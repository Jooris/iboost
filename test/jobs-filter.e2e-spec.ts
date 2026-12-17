import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };

describe('Jobs list: filter on statuses (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let planner: string;
  let status: (code: string) => string;
  /** Job ids by the status code they were given. */
  const byStatus: Record<string, string> = {};

  const list = async (query: string) =>
    ((await t.http().get(`/api/jobs?${query}`).set('Cookie', planner).expect(200)).body.items as { id: string; statusId: string }[]).map((j) => j.id).sort();

  beforeAll(async () => {
    t = await createTestApp();
    const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };
    const [company] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', ...address }).returning();
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: company.id, password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    const agent = await t.signIn('agent@a.be', pw);
    planner = await t.signIn('planner@immoboost.be', pw);

    const config = (await t.http().get('/api/config').set('Cookie', planner).expect(200)).body as Config;
    const ref = (list: string, code: string) => config.lists[list].find((r) => r.code === code)!.id;
    status = (code) => ref('job-statuses', code);

    // One project with a billboard: one install job, copied into a few statuses.
    const [panel] = await t.db.insert(s.items).values({ sku: 'PANEL', name: 'Panel', kind: 'MATERIAL', isBillboard: true, immoCompanyId: company.id }).returning();
    const [method] = await t.db
      .insert(s.installationMethods)
      .values({ code: 'BLOCKS', label: { nl: 'Blokken', fr: 'Blocs', en: 'Blocks' }, advertisementTypeId: ref('advertisement-types', 'BILLBOARD'), installMinutes: 45, removeMinutes: 30, serviceMinutes: 20 })
      .returning();
    const project = (
      await t
        .http()
        .post('/api/projects')
        .set('Cookie', agent)
        .send({ street: 'Kerkstraat', houseNumber: '1', postalCode: '9000', city: 'Gent', location: { lat: 51.05, lng: 3.72 }, purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') })
        .expect(201)
    ).body.id as string;
    await t
      .http()
      .post(`/api/projects/${project}/advertisements`)
      .set('Cookie', agent)
      .send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: panel.id, methodId: method.id })
      .expect(201);
    const [job] = await t.db.select().from(s.jobs).where(eq(s.jobs.projectId, project));
    byStatus.REQUESTED = job.id;
    for (const code of ['PLANNED', 'FINISHED']) {
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = job;
      const [copy] = await t.db.insert(s.jobs).values({ ...rest, statusId: status(code) }).returning();
      byStatus[code] = copy.id;
    }
  }, 60_000);
  afterAll(() => t.close());

  it('combines two statuses with OR, across phases', async () => {
    expect(await list(`statusIds=${status('REQUESTED')},${status('FINISHED')}`)).toEqual([byStatus.REQUESTED, byStatus.FINISHED].sort());
    expect(await list(`statusIds=${status('PLANNED')}`)).toEqual([byStatus.PLANNED]);
  });

  it('keeps phases and statusId working as before', async () => {
    expect(await list('phases=REQUESTED')).toEqual([byStatus.REQUESTED]);
    expect(await list('')).toEqual([byStatus.REQUESTED, byStatus.PLANNED].sort());
    expect(await list(`statusId=${status('PLANNED')}`)).toEqual([byStatus.PLANNED]);
    expect(await list(`phases=WORK_DONE&statusIds=${status('REQUESTED')},${status('FINISHED')}`)).toEqual([byStatus.FINISHED]);
  });

  it('refuses an id that is not a uuid', async () => {
    await t.http().get(`/api/jobs?statusIds=${status('REQUESTED')},nope`).set('Cookie', planner).expect(400);
  });
});
