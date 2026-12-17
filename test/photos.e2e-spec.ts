import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };

/** The start of a JPEG file (enough for type detection), plus some bytes. */
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]), Buffer.alloc(2000, 7)]);

describe('Job photos (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let planner: string, installer: string, otherInstaller: string, agent: string, otherAgent: string;
  let installerId: string, jobId: string;
  let status: (code: string) => string;

  const upload = (cookie: string, file: Buffer = jpeg, fields: Record<string, string> = {}, name = 'site.jpg') => {
    let req = t.http().post(`/api/jobs/${jobId}/photos`).set('Cookie', cookie);
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    return req.attach('photo', file, name);
  };

  beforeAll(async () => {
    t = await createTestApp();
    const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };
    const [a] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', ...address }).returning();
    const [b] = await t.db.insert(s.immoCompanies).values({ name: 'Immo B', ...address }).returning();
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    installerId = (await t.createUser('INSTALLER', { email: 'i1@immoboost.be', password: pw })).id;
    await t.createUser('INSTALLER', { email: 'i2@immoboost.be', password: pw });
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: a.id, password: pw });
    await t.createUser('IMMO_AGENT', { email: 'agent@b.be', immoCompanyId: b.id, password: pw });
    [planner, installer, otherInstaller, agent, otherAgent] = await Promise.all(
      ['planner@immoboost.be', 'i1@immoboost.be', 'i2@immoboost.be', 'agent@a.be', 'agent@b.be'].map((e) => t.signIn(e, pw)),
    );
    const config = (await t.http().get('/api/config').set('Cookie', planner)).body as Config;
    const ref = (list: string, code: string) => config.lists[list].find((r) => r.code === code)!.id;
    status = (code) => ref('job-statuses', code);

    const project = await t
      .http()
      .post('/api/projects')
      .set('Cookie', agent)
      .send({ street: 'Kerkstraat', houseNumber: '1', postalCode: '9000', city: 'Gent', purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') })
      .expect(201);
    await t.http().post(`/api/projects/${project.body.id}/advertisements`).set('Cookie', agent).send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: await t.billboard(project.body.immoCompanyId) }).expect(201);
    jobId = (await t.http().get(`/api/projects/${project.body.id}`).set('Cookie', agent)).body.jobs[0].id;
    await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', planner).send({ toStatusId: status('PLANNED') }).expect(200);
    await t.db.update(s.jobs).set({ assignedInstallerId: installerId }).where(eq(s.jobs.id, jobId));
  }, 60_000);
  afterAll(() => t.close());

  it('only takes photos while the job is in progress', async () => {
    await upload(installer).expect(409);
    await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', installer).send({ toStatusId: status('IN_PROGRESS') }).expect(200);
    expect(t.photos.keys()).toEqual([]); // the refused upload was deleted
  });

  it('stores a photo from the installer, with where and when it was taken', async () => {
    const res = await upload(installer, jpeg, { takenAt: '2026-12-07T09:15:00+01:00', lat: '51.05', lng: '3.72' }).expect(201);
    expect(res.body).toMatchObject({ jobId, contentType: 'image/jpeg', location: { lat: 51.05, lng: 3.72 }, uploadedById: installerId, url: `/api/jobs/${jobId}/photos/${res.body.id}` });
    expect(new Date(res.body.takenAt).toISOString()).toBe('2026-12-07T08:15:00.000Z');
    expect(res.body.storageKey).toBeUndefined();
    expect(t.photos.keys()).toEqual([expect.stringMatching(new RegExp(`^jobs/${jobId}/[0-9a-f-]{36}\\.jpg$`))]);
  });

  it('refuses what is not a photo, and cleans up', async () => {
    await upload(installer, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), {}, 'photo.jpg').expect(415);
    await upload(installer, jpeg, { lat: '51' }).expect(400);
    await upload(otherInstaller).expect(404);
    await upload(agent).expect(403);
    await t.http().post(`/api/jobs/${jobId}/photos`).set('Cookie', installer).field('lat', '51').expect(400);
    expect(t.photos.keys()).toHaveLength(1);
  });

  it('shows the photos to whoever sees the job', async () => {
    const job = (await t.http().get(`/api/jobs/${jobId}`).set('Cookie', agent).expect(200)).body;
    expect(job.photos).toHaveLength(1);
    const res = await t.http().get(job.photos[0].url).set('Cookie', agent).expect(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(Buffer.compare(res.body as Buffer, jpeg)).toBe(0);
    await t.http().get(job.photos[0].url).set('Cookie', otherAgent).expect(404);
    await t.http().get(job.photos[0].url).set('Cookie', otherInstaller).expect(404);
  });

  it('lets the installer finish with a photo; then only the office changes photos', async () => {
    await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', installer).send({ toStatusId: status('FINISHED') }).expect(200);
    const [photo] = (await t.http().get(`/api/jobs/${jobId}`).set('Cookie', planner)).body.photos;
    await upload(installer).expect(409);
    await t.http().delete(photo.url).set('Cookie', installer).expect(409);
    await t.http().delete(photo.url).set('Cookie', agent).expect(403);
    await t.http().delete(photo.url).set('Cookie', planner).expect(204);
    expect(t.photos.keys()).toEqual([]);
    await t.http().get(photo.url).set('Cookie', planner).expect(404);
  });
});
