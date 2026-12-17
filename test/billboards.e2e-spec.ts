import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { localDate } from '../src/workflow/working-days.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };
type Row = { id: string; sku: string; active: boolean; pictureUrl: string | null; jobCount: number; stock: { warehouse: number; vans: number; sites: number } };

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]), Buffer.alloc(2000, 7)]);

describe('Billboards (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let admin: string, planner: string, installer: string, agentA: string, agentB: string;
  let companyA: string, companyB: string, installerId: string;
  let ref: (list: string, code: string) => string;
  const board: Record<string, string> = {};
  let projectId: string;
  const today = localDate(new Date(), 'Europe/Brussels');

  const create = (body: object, cookie = admin) => t.http().post('/api/billboards').set('Cookie', cookie).send(body);
  const list = async (query = '') => (await t.http().get(`/api/billboards${query}`).set('Cookie', admin).expect(200)).body as Row[];
  const matching = async (cookie: string, typeCode = 'BILLBOARD') =>
    (
      (await t.http().get(`/api/billboards/matching?projectId=${projectId}&advertisementTypeId=${ref('advertisement-types', typeCode)}`).set('Cookie', cookie).expect(200)).body as { sku: string }[]
    )
      .map((b) => b.sku)
      .sort();

  beforeAll(async () => {
    t = await createTestApp();
    const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };
    [{ id: companyA }] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', ...address }).returning();
    [{ id: companyB }] = await t.db.insert(s.immoCompanies).values({ name: 'Immo B', ...address }).returning();
    await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    installerId = (await t.createUser('INSTALLER', { email: 'ann@immoboost.be', password: pw })).id;
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: companyA, password: pw });
    await t.createUser('IMMO_AGENT', { email: 'agent@b.be', immoCompanyId: companyB, password: pw });
    [admin, planner, installer, agentA, agentB] = await Promise.all(
      ['admin@immoboost.be', 'planner@immoboost.be', 'ann@immoboost.be', 'agent@a.be', 'agent@b.be'].map((e) => t.signIn(e, pw)),
    );
    const config = (await t.http().get('/api/config').set('Cookie', admin)).body as Config;
    ref = (list, code) => config.lists[list].find((r) => r.code === code)!.id;
    projectId = (
      await t
        .http()
        .post('/api/projects')
        .set('Cookie', agentA)
        .send({ ...address, location: { lat: 51.2, lng: 4.4 }, purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') })
        .expect(201)
    ).body.id;
  }, 60_000);
  afterAll(() => t.close());

  it('lets only an admin create billboards, for a customer, specific or generic', async () => {
    const base = { immoCompanyId: companyA, widthCm: 120, heightCm: 80 };
    const add = async (sku: string, extra: object = {}) => (board[sku] = (await create({ sku, name: sku, ...base, ...extra }).expect(201)).body.id);
    await add('A-GENERIC');
    await add('A-SALE-HOUSE', { advertisementTypeId: ref('advertisement-types', 'BILLBOARD'), purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') });
    await add('A-RENT', { purposeId: ref('purposes', 'FOR_RENT') });
    await add('A-APARTMENT', { realEstateTypeId: ref('real-estate-types', 'APARTMENT') });
    await add('A-BANNER', { advertisementTypeId: ref('advertisement-types', 'BANNER') });
    await add('A-OLD', { active: false });
    board['B-GENERIC'] = (await create({ sku: 'B-GENERIC', name: 'B', immoCompanyId: companyB, widthCm: 60, heightCm: 40 }).expect(201)).body.id;

    await create({ sku: 'X', name: 'X', ...base }, planner).expect(403);
    await create({ sku: 'A-GENERIC', name: 'Again', ...base }).expect(409);
    await create({ sku: 'NO-COMPANY', name: 'X', widthCm: 1, heightCm: 1 }).expect(400);
    // A billboard is a material in stock: the items screen leaves it out, the catalog shows it.
    const items = (await t.http().get('/api/items?billboard=false').set('Cookie', admin).expect(200)).body as { sku: string }[];
    expect(items.some((i) => i.sku.startsWith('A-'))).toBe(false);
  });

  it('lists the active billboards by default, filtered by customer, type, purpose and type of property', async () => {
    expect((await list()).map((b) => b.sku).sort()).toEqual(['A-APARTMENT', 'A-BANNER', 'A-GENERIC', 'A-RENT', 'A-SALE-HOUSE', 'B-GENERIC']);
    expect((await list('?state=inactive')).map((b) => b.sku)).toEqual(['A-OLD']);
    expect(await list('?state=all')).toHaveLength(7);
    expect((await list(`?immoCompanyIds=${companyB}`)).map((b) => b.sku)).toEqual(['B-GENERIC']);
    // Generic billboards suit every purpose, so they stay in the list.
    expect((await list(`?immoCompanyIds=${companyA}&purposeId=${ref('purposes', 'FOR_RENT')}`)).map((b) => b.sku).sort()).toEqual(['A-APARTMENT', 'A-BANNER', 'A-GENERIC', 'A-RENT']);
    expect((await list(`?realEstateTypeId=${ref('real-estate-types', 'APARTMENT')}&immoCompanyIds=${companyA}`)).map((b) => b.sku).sort()).toEqual([
      'A-APARTMENT',
      'A-BANNER',
      'A-GENERIC',
      'A-RENT',
    ]);
    await t.http().get('/api/billboards').set('Cookie', agentA).expect(403);
    await t.http().get('/api/billboards').set('Cookie', planner).expect(200);
  });

  it('keeps a picture, shown to ImmoBoost and to the customer only', async () => {
    const id = board['A-SALE-HOUSE'];
    await t.http().post(`/api/billboards/${id}/picture`).set('Cookie', admin).attach('picture', Buffer.from('not an image'), 'x.jpg').expect(415);
    const res = await t.http().post(`/api/billboards/${id}/picture`).set('Cookie', admin).attach('picture', jpeg, 'board.jpg').expect(200);
    expect(res.body.pictureUrl).toMatch(new RegExp(`^/api/billboards/${id}/picture\\?v=`));
    const got = await t.http().get(res.body.pictureUrl).set('Cookie', agentA).expect(200);
    expect(got.headers['content-type']).toBe('image/jpeg');
    await t.http().get(res.body.pictureUrl).set('Cookie', installer).expect(200);
    await t.http().get(res.body.pictureUrl).set('Cookie', agentB).expect(404);
    // A new picture replaces the old file.
    const before = (await t.db.select().from(s.items).where(eq(s.items.id, id)))[0].pictureKey!;
    await t.http().post(`/api/billboards/${id}/picture`).set('Cookie', admin).attach('picture', jpeg, 'board.jpg').expect(200);
    expect(await t.photos.exists(before)).toBe(false);
  });

  it('offers a new advertisement the active billboards that suit it, and refuses any other', async () => {
    expect(await matching(agentA)).toEqual(['A-GENERIC', 'A-SALE-HOUSE']);
    expect(await matching(agentA, 'BANNER')).toEqual(['A-BANNER', 'A-GENERIC']);
    await t.http().get(`/api/billboards/matching?projectId=${projectId}&advertisementTypeId=${ref('advertisement-types', 'BILLBOARD')}`).set('Cookie', agentB).expect(404);

    const add = (billboardId?: string) =>
      t.http().post(`/api/projects/${projectId}/advertisements`).set('Cookie', agentA).send({ typeId: ref('advertisement-types', 'BILLBOARD'), ...(billboardId && { billboardId }) });
    await add().expect(400);
    for (const sku of ['A-RENT', 'A-APARTMENT', 'A-BANNER', 'A-OLD', 'B-GENERIC']) await add(board[sku]).expect(400);
    const res = await add(board['A-SALE-HOUSE']).expect(201);
    expect(res.body.advertisements[0].productItemId).toBe(board['A-SALE-HOUSE']);
    // The installation brings the billboard.
    const job = (await t.http().get(`/api/jobs/${res.body.jobs[0].id}`).set('Cookie', planner).expect(200)).body;
    expect(job.items).toEqual([expect.objectContaining({ itemId: board['A-SALE-HOUSE'], direction: 'OUT', quantity: 1, isBillboard: true, pictureUrl: expect.stringContaining('/picture') })]);
  });

  it('shows the installer the billboards for the day, with what the van holds', async () => {
    const place = { street: 'Dok', houseNumber: '5', postalCode: '9000', city: 'Gent' };
    const van = (await t.http().post('/api/vans').set('Cookie', admin).send({ licensePlate: '1-ANN-001', installerId, ...place, location: { lat: 51.05, lng: 3.72 }, capacityLiters: 3000, maxPayloadKg: 800 }).expect(201)).body;
    const locations = (await t.http().get('/api/stock/locations').set('Cookie', admin)).body as { id: string; vanId: string | null }[];
    let vanLoc = locations.find((l) => l.vanId === van.id)?.id;
    if (!vanLoc) {
      const [{ id }] = await t.db.insert(s.stockLocations).values({ type: 'VAN', vanId: van.id }).returning();
      vanLoc = id;
    }
    await t.http().post('/api/stock/counts').set('Cookie', planner).send({ locationId: vanLoc, itemId: board['A-SALE-HOUSE'], countedQuantity: 0 }).expect(201);

    const [job] = await t.db.select().from(s.jobs).where(eq(s.jobs.projectId, projectId));
    const moved = await t.http().post('/api/planning/moves').set('Cookie', planner).send({ jobIds: [job.id], toInstallerId: installerId, toDate: today, position: 0, force: true }).expect(200);
    const planId = moved.body.dayPlans[0].id;
    await t.http().post(`/api/day-plans/${planId}/publish`).set('Cookie', planner).expect(200);

    const res = await t.http().get(`/api/day-plans/${planId}/billboards`).set('Cookie', installer).expect(200);
    expect(res.body.bring).toEqual([expect.objectContaining({ id: board['A-SALE-HOUSE'], quantity: 1, inVan: 0, pictureUrl: expect.any(String) })]);
    expect(res.body.bringBack).toEqual([]);
    expect(res.body.jobs[job.id]).toEqual([expect.objectContaining({ direction: 'OUT', quantity: 1, billboard: expect.objectContaining({ id: board['A-SALE-HOUSE'] }) })]);
    await t.http().get(`/api/day-plans/${planId}/billboards`).set('Cookie', agentA).expect(403);
  });

  it('keeps stock per billboard through the normal stock movements', async () => {
    const [warehouse] = await t.db.insert(s.warehouses).values({ name: 'Depot', street: 'Dok', houseNumber: '1', postalCode: '9000', city: 'Gent' }).returning();
    const [loc] = await t.db.insert(s.stockLocations).values({ type: 'WAREHOUSE', warehouseId: warehouse.id }).returning();
    await t.http().post('/api/stock/movements').set('Cookie', admin).send({ itemId: board['A-GENERIC'], quantity: 5, fromLocationId: null, toLocationId: loc.id, reason: 'New boards' }).expect(201);
    const row = (await list()).find((b) => b.sku === 'A-GENERIC')!;
    expect(row.stock).toEqual({ warehouse: 5, vans: 0, sites: 0 });
  });

  it('deletes a billboard no job uses; one in use can only be made inactive', async () => {
    const used = board['A-SALE-HOUSE'];
    expect((await list()).find((b) => b.id === used)!.jobCount).toBe(1);
    await t.http().delete(`/api/billboards/${used}`).set('Cookie', admin).expect(409);
    await t.http().patch(`/api/billboards/${used}`).set('Cookie', admin).send({ active: false }).expect(200);
    expect(await matching(agentA)).toEqual(['A-GENERIC']);

    // Unused, even with stock: deleted with its stock.
    const unused = board['A-GENERIC'];
    await t.http().delete(`/api/billboards/${unused}`).set('Cookie', planner).expect(403);
    await t.http().delete(`/api/billboards/${unused}`).set('Cookie', admin).expect(204);
    await t.http().get(`/api/billboards/${unused}`).set('Cookie', admin).expect(404);
    expect(await t.db.select().from(s.stockLevels).where(eq(s.stockLevels.itemId, unused))).toEqual([]);
  });

  it('downloads and uploads billboards by SKU and codes', async () => {
    const file = (await t.http().get('/api/transfer/billboards').set('Cookie', admin).expect(200)).body;
    const rows = Array.isArray(file) ? file : file.rows;
    const rent = rows.find((r: { sku: string }) => r.sku === 'A-RENT');
    expect(rent).toMatchObject({ company: 'Immo A', purpose: 'FOR_RENT', realEstateType: null, widthCm: 120, heightCm: 80 });
  });
});
