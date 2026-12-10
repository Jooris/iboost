import { eq, like } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { createTestApp, type TestApp } from './support/test-app.js';

describe('Test data generator (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let admin: string, planner: string;
  let companyA: string;

  beforeAll(async () => {
    t = await createTestApp();
    const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };
    const [a] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', ...address }).returning();
    const [b] = await t.db.insert(s.immoCompanies).values({ name: 'Immo B', ...address }).returning();
    companyA = a.id;
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: a.id });
    await t.createUser('IMMO_AGENT', { email: 'agent@b.be', immoCompanyId: b.id });
    await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    [admin, planner] = await Promise.all(['admin@immoboost.be', 'planner@immoboost.be'].map((e) => t.signIn(e, pw)));
  }, 60_000);
  afterEach(() => {
    delete process.env.TEST_DATA_ENABLED;
  });
  afterAll(() => t.close());

  it('is switched off unless TEST_DATA_ENABLED is true', async () => {
    await t.http().get('/api/test-data').set('Cookie', admin).expect(200, { enabled: false });
    await t.http().post('/api/test-data/projects').set('Cookie', admin).send({ projects: 1 }).expect(404);
  });

  it('is for admins only', async () => {
    process.env.TEST_DATA_ENABLED = 'true';
    await t.http().get('/api/test-data').set('Cookie', planner).expect(403);
    await t.http().post('/api/test-data/projects').set('Cookie', planner).send({ projects: 1 }).expect(403);
    await t.http().post('/api/test-data/projects').send({ projects: 1 }).expect(401);
  });

  it('creates projects with advertisements and their installation jobs', async () => {
    process.env.TEST_DATA_ENABLED = 'true';
    await t.http().get('/api/test-data').set('Cookie', admin).expect(200, { enabled: true });
    await t.http().post('/api/test-data/projects').set('Cookie', admin).send({ projects: 0 }).expect(400);

    const res = await t.http().post('/api/test-data/projects').set('Cookie', admin).send({ projects: 4, immoCompanyId: companyA }).expect(201);
    expect(res.body.projects).toBe(4);
    expect(res.body.advertisements).toBeGreaterThanOrEqual(4);

    const created = await t.db.select().from(s.projects).where(like(s.projects.reference, 'TEST-%'));
    expect(created).toHaveLength(4);
    for (const p of created) {
      expect(p.immoCompanyId).toBe(companyA);
      expect(p.location).not.toBeNull();
    }
    const ads = await t.db.select().from(s.advertisements);
    expect(ads).toHaveLength(res.body.advertisements);
    // Every advertisement gets its installation job: work for the planning.
    for (const ad of ads) {
      expect(await t.db.select().from(s.jobs).where(eq(s.jobs.advertisementId, ad.id))).toHaveLength(1);
    }
  });
});
