import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };
type Contact = { role: string; name: string; phone: string; jobId: string | null };

describe('Phone numbers and who to call (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let planner: string, ann: string, agent: string;
  let annId: string, plannerId: string, projectId: string, jobId: string;

  beforeAll(async () => {
    t = await createTestApp();
    const [company] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' }).returning();
    const admin = await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    plannerId = (await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw })).id;
    annId = (await t.createUser('INSTALLER', { email: 'ann@immoboost.be', password: pw })).id;
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: company.id, password: pw });
    [planner, ann, agent] = await Promise.all(['planner@immoboost.be', 'ann@immoboost.be', 'agent@a.be'].map((e) => t.signIn(e, pw)));
    const config = (await t.http().get('/api/config').set('Cookie', await t.signIn(admin.email, pw))).body as Config;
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

  it('lets every user keep their own phone number', async () => {
    const res = await t.http().patch('/api/users/me').set('Cookie', agent).send({ phone: '+32 470 12 34 56' }).expect(200);
    expect(res.body.phone).toBe('+32 470 12 34 56');
    expect((await t.http().get('/api/auth/me').set('Cookie', agent).expect(200)).body.phone).toBe('+32 470 12 34 56');
    await t.http().patch('/api/users/me').set('Cookie', agent).send({ phone: 'call me' }).expect(400);
    await t.http().patch('/api/users/me').set('Cookie', agent).send({ role: 'ADMIN' }).expect(400);
    await t.http().patch('/api/users/me').set('Cookie', ann).send({ phone: '0470 11 11 11' }).expect(200);
  });

  it('gives ImmoBoost the requester to call, and the customer the installer and planner', async () => {
    // Nobody to call at ImmoBoost yet: the planner has no number.
    expect(((await t.http().get(`/api/jobs/${jobId}`).set('Cookie', agent).expect(200)).body.contacts as Contact[])).toEqual([]);

    const staffView = (await t.http().get(`/api/jobs/${jobId}`).set('Cookie', planner).expect(200)).body.contacts as Contact[];
    expect(staffView).toEqual([{ role: 'REQUESTER', userId: expect.any(String), name: 'Test IMMO_AGENT', phone: '+32 470 12 34 56', jobId }]);
    expect(((await t.http().get(`/api/projects/${projectId}`).set('Cookie', planner).expect(200)).body.contacts as Contact[]).map((c) => c.role)).toEqual(['AGENT']);

    await t.db.update(s.users).set({ phone: '09 123 45 67' }).where(eq(s.users.id, plannerId));
    await t.db.update(s.jobs).set({ assignedInstallerId: annId }).where(eq(s.jobs.id, jobId));
    const customerView = (await t.http().get(`/api/projects/${projectId}`).set('Cookie', agent).expect(200)).body.contacts as Contact[];
    expect(customerView.map((c) => `${c.role}:${c.phone}`)).toEqual(['INSTALLER:0470 11 11 11', 'PLANNER:09 123 45 67']);
    // The installer on their job can call the requester.
    expect(((await t.http().get(`/api/jobs/${jobId}`).set('Cookie', ann).expect(200)).body.contacts as Contact[]).map((c) => c.role)).toEqual(['REQUESTER']);
  });
});
