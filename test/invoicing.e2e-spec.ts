import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };

describe('Price list and invoices (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let admin: string, agentA: string, agentB: string, installer: string;
  let companyA: string, companyB: string;
  let ref: (list: string, code: string) => string;
  /** Three accepted install jobs of company A, one of company B. */
  let jobsA: string[];
  let jobB: string;
  let invoiceId: string;

  /** A project with a billboard for the company; its install job is planned on `day` and accepted. */
  const acceptedJob = async (cookie: string, day: string) => {
    const project = await t
      .http()
      .post('/api/projects')
      .set('Cookie', cookie)
      .send({
        street: 'Kerkstraat',
        houseNumber: '12',
        postalCode: '9000',
        city: 'Gent',
        location: { lat: 51.0543, lng: 3.7174 },
        purposeId: ref('purposes', 'FOR_SALE'),
        realEstateTypeId: ref('real-estate-types', 'HOUSE'),
      })
      .expect(201);
    const res = await t
      .http()
      .post(`/api/projects/${project.body.id}/advertisements`)
      .set('Cookie', cookie)
      .send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: await t.billboard(project.body.immoCompanyId) })
      .expect(201);
    const job = res.body.jobs.find((j: { typeId: string }) => j.typeId === ref('job-types', 'INSTALL'));
    await t.db
      .update(s.jobs)
      .set({ statusId: ref('job-statuses', 'APPROVED'), plannedDate: day })
      .where(eq(s.jobs.id, job.id));
    return job.id as string;
  };

  beforeAll(async () => {
    t = await createTestApp();
    const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };
    [{ id: companyA }] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', ...address }).returning();
    [{ id: companyB }] = await t.db.insert(s.immoCompanies).values({ name: 'Immo B', ...address }).returning();
    await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: companyA, password: pw });
    await t.createUser('IMMO_AGENT', { email: 'agent@b.be', immoCompanyId: companyB, password: pw });
    await t.createUser('INSTALLER', { email: 'installer@immoboost.be', password: pw });
    [admin, agentA, agentB, installer] = await Promise.all(
      ['admin@immoboost.be', 'agent@a.be', 'agent@b.be', 'installer@immoboost.be'].map((e) => t.signIn(e, pw)),
    );
    const config = (await t.http().get('/api/config').set('Cookie', admin).expect(200)).body as Config;
    ref = (list, code) => config.lists[list].find((r) => r.code === code)!.id;

    jobsA = [await acceptedJob(agentA, '2026-11-03'), await acceptedJob(agentA, '2026-11-20'), await acceptedJob(agentA, '2026-12-01')];
    jobB = await acceptedJob(agentB, '2026-11-10');

    // A billable material on the first job: 2 × €3.50.
    const [block] = await t.db.insert(s.items).values({ sku: 'BLOCK', name: 'Betonblok', kind: 'MATERIAL', unitPriceCents: 350 }).returning();
    await t.db.insert(s.jobItems).values({ jobId: jobsA[0], itemId: block.id, direction: 'OUT', quantity: 2 });
  }, 60_000);
  afterAll(() => t.close());

  it('keeps the price list to admins', async () => {
    await t.http().get('/api/price-list').set('Cookie', agentA).expect(403);
    await t.http().get('/api/price-list').set('Cookie', installer).expect(403);
    await t
      .http()
      .post('/api/price-list')
      .set('Cookie', admin)
      .send({ jobTypeId: ref('job-types', 'INSTALL'), advertisementTypeId: ref('advertisement-types', 'BILLBOARD'), priceCents: 100, validFrom: '2026-02-01', validTo: '2026-01-01' })
      .expect(400);
  });

  it('prices with the company’s own price before the default, valid on the job’s day', async () => {
    const price = (values: object) =>
      t
        .http()
        .post('/api/price-list')
        .set('Cookie', admin)
        .send({ jobTypeId: ref('job-types', 'INSTALL'), advertisementTypeId: ref('advertisement-types', 'BILLBOARD'), ...values })
        .expect(201);
    await price({ priceCents: 5000, validFrom: '2026-01-01' }); // default
    await price({ priceCents: 4000, validFrom: '2026-01-01', validTo: '2026-11-30', immoCompanyId: companyA });
    await price({ priceCents: 4500, validFrom: '2026-12-01', immoCompanyId: companyA });

    const job = (id: string) => t.http().get(`/api/jobs/${id}`).set('Cookie', agentA).expect(200);
    expect((await job(jobsA[0])).body.price).toMatchObject({
      workCents: 4000,
      surchargePercent: 0,
      materials: [{ name: 'Betonblok', quantity: 2, unitPriceCents: 350, totalCents: 700 }],
      totalCents: 4700,
    });
    expect((await job(jobsA[2])).body.price.workCents).toBe(4500);
    const b = await t.http().get(`/api/jobs/${jobB}`).set('Cookie', agentB).expect(200);
    expect(b.body.price.workCents).toBe(5000);
  });

  it('shows the customer what is still to be invoiced, and nothing of other companies', async () => {
    const res = await t.http().get('/api/invoices/uninvoiced').set('Cookie', agentA).expect(200);
    expect(res.body.map((j: { id: string }) => j.id)).toEqual(jobsA);
    expect(res.body[0]).not.toHaveProperty('draftInvoiceId');
    await t.http().get('/api/invoices/uninvoiced').set('Cookie', installer).expect(403);
  });

  it('lets an admin draft an invoice, and refuses jobs of another company', async () => {
    await t.http().post('/api/invoices').set('Cookie', agentA).send({ immoCompanyId: companyA, jobIds: jobsA }).expect(403);
    await t.http().post('/api/invoices').set('Cookie', admin).send({ immoCompanyId: companyA, jobIds: [jobsA[0], jobB] }).expect(409);

    const res = await t.http().post('/api/invoices').set('Cookie', admin).send({ immoCompanyId: companyA, jobIds: jobsA }).expect(201);
    invoiceId = res.body.id;
    // 4000 + 700 + 4000 + 4500 = 13200; 21 % VAT = 2772.
    expect(res.body).toMatchObject({
      status: 'DRAFT',
      number: null,
      jobCount: 3,
      periodStart: '2026-11-03',
      periodEnd: '2026-12-01',
      subtotalCents: 13200,
      vatCents: 2772,
      totalCents: 15972,
    });
    expect(res.body.lines).toHaveLength(4);

    // A job can't be on two invoices.
    await t.http().post('/api/invoices').set('Cookie', admin).send({ immoCompanyId: companyA, jobIds: [jobsA[1]] }).expect(409);
    // The customer doesn't see the draft.
    await t.http().get(`/api/invoices/${invoiceId}`).set('Cookie', agentA).expect(404);
    expect((await t.http().get('/api/invoices').set('Cookie', agentA).expect(200)).body).toEqual([]);
  });

  it('takes a job off the draft, and puts it back', async () => {
    const res = await t.http().delete(`/api/invoices/${invoiceId}/jobs/${jobsA[0]}`).set('Cookie', admin).expect(200);
    expect(res.body).toMatchObject({ jobCount: 2, subtotalCents: 8500, periodStart: '2026-11-20' });
    const free = (await t.http().get(`/api/invoices/uninvoiced?immoCompanyId=${companyA}`).set('Cookie', admin).expect(200)).body;
    expect(free.find((j: { id: string }) => j.id === jobsA[0]).draftInvoiceId).toBeNull();
    expect(free.find((j: { id: string }) => j.id === jobsA[1]).draftInvoiceId).toBe(invoiceId);

    const back = await t.http().post(`/api/invoices/${invoiceId}/jobs`).set('Cookie', admin).send({ jobIds: [jobsA[0]] }).expect(200);
    expect(back.body).toMatchObject({ jobCount: 3, subtotalCents: 13200 });
    await t.http().delete(`/api/invoices/${invoiceId}/jobs/${jobsA[0]}`).set('Cookie', admin).expect(200);
  });

  it('issues the draft: numbered, due, and its jobs invoiced', async () => {
    const res = await t.http().post(`/api/invoices/${invoiceId}/issue`).set('Cookie', admin).expect(200);
    expect(res.body).toMatchObject({ status: 'ISSUED', number: expect.stringMatching(/^\d{4}-0001$/) });
    expect(res.body.dueDate).toBeTruthy();
    const job = await t.http().get(`/api/jobs/${jobsA[1]}`).set('Cookie', admin).expect(200);
    expect(job.body.statusId).toBe(ref('job-statuses', 'CLOSED'));

    await t.http().post(`/api/invoices/${invoiceId}/issue`).set('Cookie', admin).expect(409);
    await t.http().delete(`/api/invoices/${invoiceId}/jobs/${jobsA[1]}`).set('Cookie', admin).expect(409);

    // The customer now sees it, and only the job taken off is still pending.
    expect((await t.http().get('/api/invoices').set('Cookie', agentA).expect(200)).body).toHaveLength(1);
    await t.http().get(`/api/invoices/${invoiceId}`).set('Cookie', agentA).expect(200);
    await t.http().get(`/api/invoices/${invoiceId}`).set('Cookie', agentB).expect(404);
    const pending = await t.http().get('/api/invoices/uninvoiced').set('Cookie', agentA).expect(200);
    expect(pending.body.map((j: { id: string }) => j.id)).toEqual([jobsA[0]]);
  });

  it('numbers the next invoice on, and marks it paid', async () => {
    const draft = await t.http().post('/api/invoices').set('Cookie', admin).send({ immoCompanyId: companyB, jobIds: [jobB] }).expect(201);
    const issued = await t.http().post(`/api/invoices/${draft.body.id}/issue`).set('Cookie', admin).expect(200);
    expect(issued.body.number).toMatch(/^\d{4}-0002$/);
    const paid = await t.http().post(`/api/invoices/${draft.body.id}/paid`).set('Cookie', admin).expect(200);
    expect(paid.body.status).toBe('PAID');
    await t.http().post(`/api/invoices/${draft.body.id}/paid`).set('Cookie', admin).expect(409);
  });

  it('deletes a draft and frees its jobs', async () => {
    const draft = await t.http().post('/api/invoices').set('Cookie', admin).send({ immoCompanyId: companyA, jobIds: [jobsA[0]] }).expect(201);
    await t.http().delete(`/api/invoices/${draft.body.id}`).set('Cookie', admin).expect(204);
    const [job] = await t.db.select({ line: s.jobs.invoiceLineId }).from(s.jobs).where(eq(s.jobs.id, jobsA[0]));
    expect(job.line).toBeNull();
  });

  it('hides prices from installers', async () => {
    await t.db.update(s.jobs).set({ assignedInstallerId: (await t.db.select().from(s.users).where(eq(s.users.email, 'installer@immoboost.be')))[0].id }).where(eq(s.jobs.id, jobsA[0]));
    const res = await t.http().get(`/api/jobs/${jobsA[0]}`).set('Cookie', installer).expect(200);
    expect(res.body.price).toBeNull();
  });
});
