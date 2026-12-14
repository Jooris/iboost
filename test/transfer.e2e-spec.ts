import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type ExportFile = { format: string; version: number; section: string; rows: Record<string, unknown>[] };

describe('Downloading and uploading admin data (e2e)', () => {
  let t: TestApp;
  let admin: string, planner: string;
  const pw = 'correct horse battery';
  const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };

  const download = async (section: string, cookie = admin) => (await t.http().get(`/api/transfer/${section}`).set('Cookie', cookie).expect(200)).body as ExportFile;
  const upload = (section: string, file: unknown, { dryRun = false, cookie = admin } = {}) =>
    t
      .http()
      .post(`/api/transfer/${section}${dryRun ? '?dryRun=true' : ''}`)
      .set('Cookie', cookie)
      .attach('file', Buffer.from(typeof file === 'string' ? file : JSON.stringify(file)), 'export.json');
  const fileOf = (section: string, rows: unknown[]) => ({ format: 'immoboost-export', version: 1, section, rows });

  beforeAll(async () => {
    t = await createTestApp();
    await t.db.insert(s.immoCompanies).values({ name: 'Immo A', ...address });
    await t.db.insert(s.publicHolidays).values({ date: '2031-12-25', label: { nl: 'Kerstmis', fr: 'Noël', en: 'Christmas' } });
    await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    await t.createUser('INSTALLER', { email: 'jo@immoboost.be' });
    admin = await t.signIn('admin@immoboost.be', pw);
    planner = await t.signIn('planner@immoboost.be', pw);
  }, 60_000);
  afterAll(() => t.close());

  it('downloads a file that refers by code, not by id, and uploads it back unchanged', async () => {
    const res = await t.http().get('/api/transfer/lists').set('Cookie', admin).expect(200);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="immoboost-lists-\d{4}-\d{2}-\d{2}\.json"/);
    const file = res.body as ExportFile;
    expect(file).toMatchObject({ format: 'immoboost-export', version: 1, section: 'lists' });
    expect(file.rows.find((r) => r.list === 'advertisement-types' && r.code === 'BILLBOARD')).toMatchObject({ stickerApplicable: true });
    expect(JSON.stringify(file.rows)).not.toMatch(/"id"/);

    const again = await upload('lists', file).expect(200);
    expect(again.body).toEqual({ dryRun: false, created: [], updated: [], unchanged: file.rows.length });
  });

  it('previews without saving, then creates and updates by code', async () => {
    const rows = [
      { list: 'advertisement-types', code: 'TRAILER', label: { nl: 'Aanhangwagen', fr: 'Remorque', en: 'Trailer' } },
      { list: 'purposes', code: 'FOR_SALE', label: { nl: 'Te koop!', fr: 'À vendre', en: 'For sale' } },
    ];
    const existingSale = (await download('lists')).rows.find((r) => r.list === 'purposes' && r.code === 'FOR_SALE');
    expect(existingSale).toBeDefined();

    const preview = await upload('lists', fileOf('lists', rows), { dryRun: true }).expect(200);
    expect(preview.body).toEqual({ dryRun: true, created: ['advertisement-types:TRAILER'], updated: ['purposes:FOR_SALE'], unchanged: 0 });
    expect((await download('lists')).rows.some((r) => r.code === 'TRAILER')).toBe(false);

    await upload('lists', fileOf('lists', rows)).expect(200);
    const after = (await download('lists')).rows;
    expect(after.find((r) => r.code === 'TRAILER')).toMatchObject({ active: true, stickerApplicable: false });
    expect(after.find((r) => r.list === 'purposes' && r.code === 'FOR_SALE')).toMatchObject({ label: { nl: 'Te koop!' } });
  });

  it('moves a default and refuses a file that leaves a group without one', async () => {
    const statuses = (await download('lists')).rows.filter((r) => r.list === 'urgencies');
    const high = statuses.find((r) => r.code === 'HIGH')!;
    await upload('lists', fileOf('lists', [{ ...high, isDefault: true }])).expect(200);
    const after = (await download('lists')).rows.filter((r) => r.list === 'urgencies' && r.isDefault);
    expect(after.map((r) => r.code)).toEqual(['HIGH']);

    const res = await upload('lists', fileOf('lists', [{ ...high, isDefault: false }])).expect(400);
    expect(res.body.message).toMatch(/urgencies: exactly one value must be the default/);
  });

  it('reports every invalid row at once and saves nothing', async () => {
    const res = await upload(
      'holidays',
      fileOf('holidays', [
        { date: '2031-07-21', label: { nl: 'Nationale feestdag', fr: 'Fête nationale', en: 'National day' } },
        { date: 'not a date', label: { nl: 'x', fr: 'x', en: 'x' } },
        { date: '2031-07-21', label: { nl: 'x', fr: 'x', en: 'x' } },
      ]),
    ).expect(400);
    expect(res.body.message).toEqual([expect.stringMatching(/^Row 2: date:/), 'Row 3: 2031-07-21 is also row 1']);
    expect((await download('holidays')).rows.some((r) => r.date === '2031-07-21')).toBe(false);
  });

  it('rolls back the whole file when one row refers to something unknown', async () => {
    const res = await upload(
      'transitions',
      fileOf('transitions', [
        { from: 'REQUESTED', to: 'CANCELLED', allowedRoles: ['ADMIN'] },
        { from: 'REQUESTED', to: 'NOPE', allowedRoles: ['ADMIN'] },
      ]),
    ).expect(400);
    expect(res.body.message).toBe('Row 2 (REQUESTED > NOPE): No job-statuses value with code "NOPE"');
  });

  it('refuses another screen\'s file, a foreign file and broken JSON', async () => {
    expect((await upload('holidays', fileOf('lists', []))).body.message).toBe('This file holds "lists", not "holidays"');
    expect((await upload('holidays', { rows: [] }).expect(400)).body.message).toContain('format: Not an ImmoBoost export file');
    expect((await upload('holidays', '{ nope').expect(400)).body.message).toBe('file: not valid JSON');
  });

  it('checks settings against their definition', async () => {
    const res = await upload('settings', fileOf('settings', [{ key: 'vatPercent', value: 400 }])).expect(400);
    expect(res.body.message[0]).toMatch(/^Row 1: value:/);
    await upload('settings', fileOf('settings', [{ key: 'vatPercent', value: 6 }])).expect(200);
    expect((await download('settings')).rows.find((r) => r.key === 'vatPercent')).toEqual({ key: 'vatPercent', value: 6 });
  });

  it('imports items and methods by SKU and code', async () => {
    await upload(
      'items',
      fileOf('items', [{ sku: 'POLE-2M', name: 'Paal 2 m', kind: 'MATERIAL', company: null, category: null }]),
    ).expect(200);
    const res = await upload(
      'methods',
      fileOf('methods', [
        {
          code: 'POLE_IN_GROUND',
          label: { nl: 'Paal', fr: 'Poteau', en: 'Pole' },
          advertisementType: 'BILLBOARD',
          installMinutes: 30,
          removeMinutes: 20,
          serviceMinutes: 15,
          groundTypes: ['SOIL'],
          items: [{ sku: 'POLE-2M', quantity: 2 }],
        },
      ]),
    ).expect(200);
    expect(res.body.created).toEqual(['POLE_IN_GROUND']);
    const method = (await download('methods')).rows.find((r) => r.code === 'POLE_IN_GROUND');
    expect(method).toMatchObject({ groundTypes: ['SOIL'], realEstateTypes: [], items: [{ sku: 'POLE-2M', quantity: 2, returnedOnRemoval: false }] });
  });

  it('invites new users only after a real import, and keeps companies apart', async () => {
    const newUser = { email: 'New.Agent@Immo-a.be', firstName: 'Nora', lastName: 'Agent', role: 'IMMO_AGENT', company: 'Immo A' };
    const mailsBefore = t.mails.length;
    await upload('users', fileOf('users', [newUser]), { dryRun: true }).expect(200);
    expect(t.mails.length).toBe(mailsBefore);
    const res = await upload('users', fileOf('users', [newUser])).expect(200);
    expect(res.body.created).toEqual(['new.agent@immo-a.be']);
    await vi_waitFor(() => t.mails.length > mailsBefore);
    expect(t.mails.at(-1)?.to).toBe('new.agent@immo-a.be');

    const moved = await upload('users', fileOf('users', [{ ...newUser, company: null, role: 'PLANNER' }])).expect(400);
    expect(moved.body.message).toMatch(/cannot move to another immo company/);
    const self = await upload('users', fileOf('users', [{ email: 'admin@immoboost.be', firstName: 'Test', lastName: 'ADMIN', role: 'ADMIN', active: false }])).expect(400);
    expect(self.body.message).toMatch(/cannot change your own role or deactivate yourself/);
  });

  it('lets a planner move schedules and count stock, but not change users', async () => {
    await t.http().get('/api/transfer/users').set('Cookie', planner).expect(403);

    const schedule = { installer: 'jo@immoboost.be', week: [{ weekday: 1, startTime: '07:00', endTime: '15:00' }], absences: [{ startDate: '2031-08-01', endDate: '2031-08-15' }] };
    await upload('schedules', fileOf('schedules', [schedule]), { cookie: planner }).expect(200);
    expect((await download('schedules', planner)).rows).toEqual([{ ...schedule, absences: [{ startDate: '2031-08-01', endDate: '2031-08-15', reason: null }] }]);

    await upload('fleet', fileOf('fleet', [{ type: 'warehouse', name: 'Depot', ...address }])).expect(200);
    await upload('stock', fileOf('stock', [{ warehouse: 'Depot', sku: 'POLE-2M', quantity: 12 }]), { cookie: planner }).expect(200);
    expect((await download('stock', planner)).rows).toEqual([{ warehouse: 'Depot', sku: 'POLE-2M', quantity: 12 }]);
    const [movement] = await t.db.select().from(s.stockMovements).where(eq(s.stockMovements.quantity, 12));
    expect(movement.reason).toBe('Inventory count: uploaded file');
  });

  it('uploads every screen\'s own download back as unchanged', async () => {
    await upload('fleet', fileOf('fleet', [{ type: 'van', licensePlate: '1-abc-123', installer: 'JO@immoboost.be', ...address, location: { lat: 51.2, lng: 4.4 }, capacityLiters: 3000, maxPayloadKg: 800 }])).expect(200);
    await upload('pricing', fileOf('pricing', [{ jobType: 'INSTALL', advertisementType: 'BILLBOARD', priceCents: 9500, validFrom: '2031-01-01' }])).expect(200);
    const sections = ['users', 'companies', 'schedules', 'stock', 'fleet', 'items', 'methods', 'lists', 'transitions', 'holidays', 'pricing', 'settings'];
    for (const section of sections) {
      const file = await download(section);
      expect(file.rows.length, section).toBeGreaterThan(0);
      const res = await upload(section, file);
      expect(res.status, `${section}: ${JSON.stringify(res.body)}`).toBe(200);
      expect(res.body, section).toEqual({ dryRun: false, created: [], updated: [], unchanged: file.rows.length });
    }
  });
});

async function vi_waitFor(check: () => boolean) {
  for (let i = 0; i < 50 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
}
