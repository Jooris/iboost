import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { codaStatement } from './support/coda.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };
type InvoiceRow = { id: string; status: string; paidCents: number; totalCents: number; reminderCount: number; structuredReference: string | null };

describe('Invoice PDF, payments and reminders (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let admin: string, agentA: string, agentB: string;
  let companyA: string, companyB: string;
  let ref: (list: string, code: string) => string;
  /** Issued invoices: two for A (one job each), one for B. */
  let invA1: InvoiceRow, invA2: InvoiceRow, invB: InvoiceRow;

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
    await t.db.update(s.jobs).set({ statusId: ref('job-statuses', 'APPROVED'), plannedDate: day }).where(eq(s.jobs.id, job.id));
    return job.id as string;
  };
  const issue = async (companyId: string, jobIds: string[]) => {
    const draft = await t.http().post('/api/invoices').set('Cookie', admin).send({ immoCompanyId: companyId, jobIds }).expect(201);
    return (await t.http().post(`/api/invoices/${draft.body.id}/issue`).set('Cookie', admin).expect(200)).body as InvoiceRow;
  };
  const invoice = async (id: string) => (await t.http().get(`/api/invoices/${id}`).set('Cookie', admin).expect(200)).body as InvoiceRow;
  const importCoda = (content: string) =>
    t.http().post('/api/payments/import').set('Cookie', admin).attach('file', Buffer.from(content, 'latin1'), 'statement.cod');

  beforeAll(async () => {
    t = await createTestApp();
    const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };
    [{ id: companyA }] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', billingEmail: 'boekhouding@a.be', ...address }).returning();
    [{ id: companyB }] = await t.db.insert(s.immoCompanies).values({ name: 'Immo B', defaultLocale: 'fr', ...address }).returning();
    await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: companyA, password: pw });
    await t.createUser('IMMO_AGENT', { email: 'agent@b.be', immoCompanyId: companyB, password: pw });
    [admin, agentA, agentB] = await Promise.all(['admin@immoboost.be', 'agent@a.be', 'agent@b.be'].map((e) => t.signIn(e, pw)));
    const config = (await t.http().get('/api/config').set('Cookie', admin).expect(200)).body as Config;
    ref = (list, code) => config.lists[list].find((r) => r.code === code)!.id;
    await t
      .http()
      .post('/api/price-list')
      .set('Cookie', admin)
      .send({ jobTypeId: ref('job-types', 'INSTALL'), advertisementTypeId: ref('advertisement-types', 'BILLBOARD'), priceCents: 10000, validFrom: '2026-01-01' })
      .expect(201);
    await t.http().put('/api/config/settings/invoiceIssuerIban').set('Cookie', admin).send({ value: 'BE68 5390 0754 7034' }).expect(200);

    invA1 = await issue(companyA, [await acceptedJob(agentA, '2026-11-03')]);
    invA2 = await issue(companyA, [await acceptedJob(agentA, '2026-11-04')]);
    invB = await issue(companyB, [await acceptedJob(agentB, '2026-11-05')]);
  }, 60_000);
  afterAll(() => t.close());

  it('gives each issued invoice a valid structured communication', () => {
    expect(invA1.structuredReference).toMatch(/^\d{12}$/);
    const digits = invA1.structuredReference!;
    expect(Number(BigInt(digits.slice(0, 10)) % 97n) || 97).toBe(Number(digits.slice(10)));
    expect(new Set([invA1, invA2, invB].map((i) => i.structuredReference)).size).toBe(3);
    expect(invA1.totalCents).toBe(12100);
  });

  it('serves the invoice as a PDF to admins and to its own company only', async () => {
    const res = await t.http().get(`/api/invoices/${invA1.id}/pdf`).set('Cookie', agentA).buffer(true).expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/factuur-\d{4}-0001\.pdf/);
    expect(Buffer.from(res.body).subarray(0, 5).toString()).toBe('%PDF-');
    await t.http().get(`/api/invoices/${invA1.id}/pdf`).set('Cookie', agentB).expect(404);
    const fr = await t.http().get(`/api/invoices/${invB.id}/pdf`).set('Cookie', admin).expect(200);
    expect(fr.headers['content-disposition']).toMatch(/facture-/);
  });

  it('matches imported bank credits by structured communication, exact or deviating', async () => {
    const coda = codaStatement([
      { ref: 'A1', cents: 12100, valueDate: '051226', structured: invA1.structuredReference! },
      // Typed by hand in the free communication, and too little.
      { ref: 'A2', cents: 10000, valueDate: '061226', communication: `fact +++${invA2.structuredReference!.slice(0, 3)}/${invA2.structuredReference!.slice(3, 7)}/${invA2.structuredReference!.slice(7)}+++` },
      { ref: 'X', cents: 2100, valueDate: '061226', communication: 'rest factuur', name: 'Immo A BV' },
      { ref: 'D', cents: 5000, valueDate: '061226', debit: true },
    ]);
    const res = await importCoda(coda).expect(200);
    expect(res.body).toEqual({ found: 3, duplicates: 0, matched: 1, deviating: 1, unmatched: 1 });

    expect(await invoice(invA1.id)).toMatchObject({ status: 'PAID', paidCents: 12100 });
    expect(await invoice(invA2.id)).toMatchObject({ status: 'ISSUED', paidCents: 10000 });

    // The same statement again adds nothing.
    expect((await importCoda(coda).expect(200)).body).toMatchObject({ found: 3, duplicates: 3 });

    const deviating = (await t.http().get('/api/invoices?view=deviating').set('Cookie', admin).expect(200)).body as InvoiceRow[];
    expect(deviating.map((i) => i.id)).toEqual([invA2.id]);
    const unpaid = (await t.http().get('/api/invoices?view=unpaid').set('Cookie', admin).expect(200)).body as InvoiceRow[];
    expect(unpaid.map((i) => i.id).sort()).toEqual([invA2.id, invB.id].sort());
  });

  it('lets an admin put an unmatched payment on an invoice, which settles it', async () => {
    const unmatched = (await t.http().get('/api/payments?match=UNMATCHED').set('Cookie', admin).expect(200)).body;
    expect(unmatched).toHaveLength(1);
    expect(unmatched[0]).toMatchObject({ amountCents: 2100, counterpartyName: 'Immo A BV', source: 'CODA' });
    const res = await t.http().patch(`/api/payments/${unmatched[0].id}`).set('Cookie', admin).send({ invoiceId: invA2.id }).expect(200);
    expect(res.body.match).toBe('MATCHED');
    expect(await invoice(invA2.id)).toMatchObject({ status: 'PAID', paidCents: 12100 });
    const onInvoice = (await t.http().get(`/api/invoices/${invA2.id}/payments`).set('Cookie', admin).expect(200)).body;
    expect(onInvoice.map((p: { match: string }) => p.match)).toEqual(['MATCHED', 'MATCHED']);

    // Taken off again, the invoice is open again.
    await t.http().patch(`/api/payments/${unmatched[0].id}`).set('Cookie', admin).send({ invoiceId: null }).expect(200);
    expect(await invoice(invA2.id)).toMatchObject({ status: 'ISSUED', paidCents: 10000 });
    await t.http().patch(`/api/payments/${unmatched[0].id}`).set('Cookie', admin).send({ ignore: true }).expect(200);
    expect((await t.http().get('/api/payments?match=UNMATCHED').set('Cookie', admin).expect(200)).body).toEqual([]);
    await t.http().get('/api/payments').set('Cookie', agentA).expect(403);
  });

  it('records a manual part payment, and marking paid pays what is open', async () => {
    const part = await t.http().post(`/api/invoices/${invA2.id}/payments`).set('Cookie', admin).send({ amountCents: 1000, note: 'cash' }).expect(201);
    expect(part.body).toMatchObject({ status: 'ISSUED', paidCents: 11000 });
    const paid = await t.http().post(`/api/invoices/${invA2.id}/paid`).set('Cookie', admin).expect(200);
    expect(paid.body).toMatchObject({ status: 'PAID', paidCents: 12100 });
  });

  it('lists overdue invoices and sends reminders with the invoice, keeping track', async () => {
    await t.db.update(s.invoices).set({ dueDate: '2026-01-31' }).where(eq(s.invoices.id, invB.id));
    const overdue = (await t.http().get('/api/invoices?view=overdue').set('Cookie', admin).expect(200)).body as InvoiceRow[];
    expect(overdue.map((i) => i.id)).toEqual([invB.id]);

    // Company B has no billing address yet.
    await t.http().post(`/api/invoices/${invB.id}/reminders`).set('Cookie', admin).send({}).expect(400);
    await t.db.update(s.immoCompanies).set({ billingEmail: 'compta@b.be' }).where(eq(s.immoCompanies.id, companyB));

    await t.http().post(`/api/invoices/${invB.id}/reminders`).set('Cookie', admin).send({}).expect(201);
    const history = (await t.http().post(`/api/invoices/${invB.id}/reminders`).set('Cookie', admin).send({ note: 'Dernier rappel.' }).expect(201)).body;
    expect(history.map((r: { level: number; sentTo: string }) => [r.level, r.sentTo])).toEqual([
      [1, 'compta@b.be'],
      [2, 'compta@b.be'],
    ]);
    const mail = t.mails.at(-1)!;
    expect(mail).toMatchObject({ to: 'compta@b.be', subject: expect.stringMatching(/^2e rappel : facture \d{4}-0003$/) });
    expect(mail.text).toContain('Dernier rappel.');
    expect(mail.text).toContain('+++');
    expect(mail.attachments).toEqual([expect.stringMatching(/^facture-\d{4}-0003\.pdf$/)]);

    const listed = (await t.http().get('/api/invoices?view=overdue').set('Cookie', admin).expect(200)).body as InvoiceRow[];
    expect(listed[0].reminderCount).toBe(2);
    // Paid invoices get none.
    await t.http().post(`/api/invoices/${invA1.id}/reminders`).set('Cookie', admin).send({}).expect(409);
    await t.http().post(`/api/invoices/${invB.id}/reminders`).set('Cookie', agentB).send({}).expect(403);
  });

  it('picks up the daily statements from the inbox, archives them and logs each import', async () => {
    await t.statements.put('inbox/2026-12-07.cod', codaStatement([{ ref: 'B1', cents: 12100, valueDate: '071226', structured: invB.structuredReference! }], '002'));
    await t.statements.put('inbox/notes.txt', 'not a statement');

    const run = await t.http().post('/api/payments/inbox/run').set('Cookie', admin).expect(200);
    expect(run.body.files).toEqual([
      { filename: '2026-12-07.cod', ok: true, found: 1, duplicates: 0, matched: 1, deviating: 0, unmatched: 0 },
      { filename: 'notes.txt', ok: false, error: expect.stringMatching(/CODA/) },
    ]);
    expect(await invoice(invB.id)).toMatchObject({ status: 'PAID', paidCents: 12100 });

    const month = new Date().toISOString().slice(0, 7);
    expect(await t.statements.exists('inbox/2026-12-07.cod')).toBe(false);
    expect(await t.statements.exists(`processed/${month}/2026-12-07.cod`)).toBe(true);
    expect(await t.statements.exists('failed/notes.txt')).toBe(true);
    // Nothing left: a second run does nothing.
    expect((await t.http().post('/api/payments/inbox/run').set('Cookie', admin).expect(200)).body.files).toEqual([]);

    const imports = (await t.http().get('/api/payments/imports').set('Cookie', admin).expect(200)).body;
    expect(imports.slice(0, 2).map((i: { filename: string; source: string; matched: number; error: string | null }) => [i.filename, i.source, i.matched, i.error === null]).sort()).toEqual([
      ['2026-12-07.cod', 'INBOX', 1, true],
      ['notes.txt', 'INBOX', 0, false],
    ]);
    expect(imports.some((i: { source: string }) => i.source === 'UPLOAD')).toBe(true);
    await t.http().post('/api/payments/inbox/run').set('Cookie', agentA).expect(403);
  });
});
