import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };
type Entry = { kind: 'COMMENT' | 'STATUS'; jobId: string | null; body?: string; authorName?: string; changedByName?: string | null };

describe('Comments: ImmoBoost talks about projects and jobs (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let planner: string, admin: string, ann: string, agent: string;
  let annId: string, projectId: string, jobId: string;

  beforeAll(async () => {
    t = await createTestApp();
    const [company] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' }).returning();
    await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    annId = (await t.createUser('INSTALLER', { email: 'ann@immoboost.be', password: pw })).id;
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: company.id, password: pw });
    [admin, planner, ann, agent] = await Promise.all(['admin@immoboost.be', 'planner@immoboost.be', 'ann@immoboost.be', 'agent@a.be'].map((e) => t.signIn(e, pw)));
    const config = (await t.http().get('/api/config').set('Cookie', admin)).body as Config;
    const ref = (list: string, code: string) => config.lists[list].find((r) => r.code === code)!.id;
    projectId = (
      await t
        .http()
        .post('/api/projects')
        .set('Cookie', agent)
        .send({ street: 'Kerkstraat', houseNumber: '1', postalCode: '9000', city: 'Gent', location: { lat: 51, lng: 3.7 }, purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') })
        .expect(201)
    ).body.id;
    await t.http().post(`/api/projects/${projectId}/advertisements`).set('Cookie', agent).send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: await t.billboard(company.id) }).expect(201);
    jobId = (await t.http().get(`/api/projects/${projectId}`).set('Cookie', agent)).body.jobs[0].id;
  }, 60_000);
  afterAll(() => t.close());

  it('keeps comments on a job and on its project, in one log with the status steps', async () => {
    const onJob = await t.http().post(`/api/jobs/${jobId}/comments`).set('Cookie', planner).send({ body: 'Call the agent before going' }).expect(201);
    expect((onJob.body as Entry[]).map((e) => e.kind)).toEqual(['STATUS', 'COMMENT']);
    expect(onJob.body[1]).toMatchObject({ body: 'Call the agent before going', authorName: 'Test PLANNER', jobId });

    await t.http().post(`/api/projects/${projectId}/comments`).set('Cookie', admin).send({ body: 'Big customer: extra care' }).expect(201);
    const log = (await t.http().get(`/api/projects/${projectId}/log`).set('Cookie', planner).expect(200)).body as Entry[];
    // The full log: the job's request (made by the agent), the job comment and the project comment.
    expect(log.map((e) => `${e.kind}:${e.body ?? e.changedByName}`)).toEqual(['STATUS:Test IMMO_AGENT', 'COMMENT:Call the agent before going', 'COMMENT:Big customer: extra care']);
    // The job's own log only has what is about the job.
    expect(((await t.http().get(`/api/jobs/${jobId}/log`).set('Cookie', planner).expect(200)).body as Entry[]).length).toBe(2);

    await t.http().post(`/api/projects/${projectId}/comments`).set('Cookie', admin).send({ body: '  ' }).expect(400);
  });

  it('is ImmoBoost’s only: installers on their own jobs, never the immo company', async () => {
    await t.http().get(`/api/jobs/${jobId}/log`).set('Cookie', agent).expect(403);
    await t.http().get(`/api/projects/${projectId}/log`).set('Cookie', agent).expect(403);
    await t.http().post(`/api/projects/${projectId}/comments`).set('Cookie', agent).send({ body: 'Hi' }).expect(403);
    await t.http().get(`/api/jobs/${jobId}/log`).set('Cookie', ann).expect(404);
    await t.http().get(`/api/projects/${projectId}/log`).set('Cookie', ann).expect(403);

    await t.db.update(s.jobs).set({ assignedInstallerId: annId });
    await t.http().post(`/api/jobs/${jobId}/comments`).set('Cookie', ann).send({ body: 'Gate code is 1234' }).expect(201);
  });
});
