import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Config = { lists: Record<string, { id: string; code: string }[]> };

describe('Catalog, fleet and stock (e2e)', () => {
  let t: TestApp;
  const pw = 'correct horse battery';
  let admin: string, planner: string, installer: string, otherInstaller: string, agent: string;
  let installerId: string, otherInstallerId: string, companyId: string;
  let ref: (list: string, code: string) => string;
  const status = (code: string) => ref('job-statuses', code);
  let panelId: string, blockId: string, drillId: string, methodId: string;
  let warehouseLoc: string, vanLoc: string, otherVanLoc: string;

  const level = async (locationId: string, itemId: string) => {
    const rows = (await t.http().get(`/api/stock/levels?locationId=${locationId}&itemId=${itemId}&includeEmpty=true`).set('Cookie', planner).expect(200)).body;
    return rows[0]?.quantity ?? 0;
  };
  const move = (cookie: string, body: object) => t.http().post('/api/stock/movements').set('Cookie', cookie).send(body);

  beforeAll(async () => {
    t = await createTestApp();
    const address = { street: 'Meir', houseNumber: '1', postalCode: '2000', city: 'Antwerpen' };
    const [company] = await t.db.insert(s.immoCompanies).values({ name: 'Immo A', ...address }).returning();
    const [other] = await t.db.insert(s.immoCompanies).values({ name: 'Immo B', ...address }).returning();
    companyId = company.id;
    await t.createUser('ADMIN', { email: 'admin@immoboost.be', password: pw });
    await t.createUser('PLANNER', { email: 'planner@immoboost.be', password: pw });
    installerId = (await t.createUser('INSTALLER', { email: 'i1@immoboost.be', password: pw })).id;
    otherInstallerId = (await t.createUser('INSTALLER', { email: 'i2@immoboost.be', password: pw })).id;
    await t.createUser('IMMO_AGENT', { email: 'agent@a.be', immoCompanyId: company.id, password: pw });
    [admin, planner, installer, otherInstaller, agent] = await Promise.all(
      ['admin@immoboost.be', 'planner@immoboost.be', 'i1@immoboost.be', 'i2@immoboost.be', 'agent@a.be'].map((e) => t.signIn(e, pw)),
    );
    const config = (await t.http().get('/api/config').set('Cookie', admin)).body as Config;
    ref = (list, code) => config.lists[list].find((r) => r.code === code)!.id;
    await t.db.insert(s.items).values({ sku: 'B-PANEL', name: 'Immo B panel', kind: 'MATERIAL', immoCompanyId: other.id });
  }, 60_000);
  afterAll(() => t.close());

  describe('catalog', () => {
    it('lets an admin add items', async () => {
      const add = (body: object) => t.http().post('/api/items').set('Cookie', admin).send(body).expect(201);
      panelId = (await add({ sku: 'A-PANEL', name: 'Immo A panel 120x80', kind: 'MATERIAL', immoCompanyId: companyId, volumeLiters: 30, weightKg: 4 })).body.id;
      // The panel is the board advertisements put on site: a billboard.
      await t.db.update(s.items).set({ isBillboard: true }).where(eq(s.items.id, panelId));
      blockId = (await add({ sku: 'BLOCK', name: 'Concrete block', kind: 'MATERIAL', volumeLiters: 10, weightKg: 25 })).body.id;
      drillId = (await add({ sku: 'DRILL', name: 'Drill', kind: 'TOOL' })).body.id;
      await t.http().post('/api/items').set('Cookie', planner).send({ sku: 'X', name: 'X', kind: 'TOOL' }).expect(403);
      await t.http().post('/api/items').set('Cookie', admin).send({ sku: 'BLOCK', name: 'Again', kind: 'MATERIAL' }).expect(409);
    });

    it("shows immo users generic materials and their own, not other companies' or tools", async () => {
      const skus = (await t.http().get('/api/items').set('Cookie', agent).expect(200)).body.map((i: { sku: string }) => i.sku).sort();
      expect(skus).toEqual(['A-PANEL', 'BLOCK']);
    });

    it('lets an admin define an installation method with its materials', async () => {
      const res = await t
        .http()
        .post('/api/installation-methods')
        .set('Cookie', admin)
        .send({
          code: 'BILLBOARD_BLOCKS',
          label: { nl: 'Op betonblokken', fr: 'Sur blocs de béton', en: 'On concrete blocks' },
          advertisementTypeId: ref('advertisement-types', 'BILLBOARD'),
          maxWidthCm: 200,
          installMinutes: 40,
          removeMinutes: 25,
          serviceMinutes: 15,
          groundTypeIds: [ref('ground-types', 'PAVEMENT'), ref('ground-types', 'GRAVEL')],
          items: [
            { itemId: blockId, quantity: 4, returnedOnRemoval: true },
            { itemId: drillId, quantity: 1 },
          ],
        })
        .expect(201);
      methodId = res.body.id;
      expect(res.body.items.map((i: { sku: string; quantity: number }) => `${i.quantity} ${i.sku}`)).toEqual(['4 BLOCK', '1 DRILL']);
      expect(res.body.groundTypeIds).toHaveLength(2);
    });

    it('suggests methods that fit the ground and size', async () => {
      const suggest = async (query: string) =>
        (await t.http().get(`/api/installation-methods/suggest?advertisementTypeId=${ref('advertisement-types', 'BILLBOARD')}&${query}`).set('Cookie', agent).expect(200)).body.map(
          (m: { code: string }) => m.code,
        );
      expect(await suggest(`groundTypeId=${ref('ground-types', 'PAVEMENT')}&widthCm=120`)).toEqual(['BILLBOARD_BLOCKS']);
      expect(await suggest(`groundTypeId=${ref('ground-types', 'SOIL')}`)).toEqual([]);
      expect(await suggest('widthCm=300')).toEqual([]);
    });
  });

  describe('fleet and stock', () => {
    it('creates warehouses and vans with their stock locations', async () => {
      const warehouse = await t
        .http()
        .post('/api/warehouses')
        .set('Cookie', admin)
        .send({ name: 'Depot Gent', street: 'Dok', houseNumber: '5', postalCode: '9000', city: 'Gent', location: { lat: 51.07, lng: 3.73 } })
        .expect(201);
      warehouseLoc = warehouse.body.stockLocationId;
      expect(warehouse.body.location).toEqual({ lat: 51.07, lng: 3.73 });

      const van = (installer: string, plate: string) =>
        t
          .http()
          .post('/api/vans')
          .set('Cookie', admin)
          .send({ licensePlate: plate, installerId: installer, street: 'Hoek', houseNumber: '1', postalCode: '9000', city: 'Gent', capacityLiters: 6000, maxPayloadKg: 1000 })
          .expect(201);
      vanLoc = (await van(installerId, '1-abc-123')).body.stockLocationId;
      otherVanLoc = (await van(otherInstallerId, '1-XYZ-999')).body.stockLocationId;
      expect((await t.http().get('/api/vans').set('Cookie', installer)).body.map((v: { licensePlate: string }) => v.licensePlate)).toEqual(['1-ABC-123', '1-XYZ-999']);

      await t
        .http()
        .post('/api/vans')
        .set('Cookie', admin)
        .send({ licensePlate: 'X', installerId: (await t.db.select().from(s.users).where(eq(s.users.role, 'PLANNER')))[0].id, street: 'a', houseNumber: '1', postalCode: '1', city: 'a', capacityLiters: 1, maxPayloadKg: 1 })
        .expect(400);
      await t.http().get('/api/stock/levels').set('Cookie', agent).expect(403);
    });

    it('books purchases and refuses taking more than there is', async () => {
      await move(planner, { itemId: blockId, quantity: 20, fromLocationId: null, toLocationId: warehouseLoc, reason: 'Purchase' }).expect(201);
      await move(planner, { itemId: panelId, quantity: 5, fromLocationId: null, toLocationId: warehouseLoc, reason: 'Delivered by printer' }).expect(201);
      expect(await level(warehouseLoc, blockId)).toBe(20);
      await move(planner, { itemId: blockId, quantity: 21, fromLocationId: warehouseLoc, toLocationId: vanLoc, reason: 'x' }).expect(409);
      await move(planner, { itemId: blockId, quantity: 1, fromLocationId: null, toLocationId: null, reason: 'x' }).expect(400);
    });

    it('lets installers load only their own van at a warehouse', async () => {
      await move(installer, { itemId: blockId, quantity: 8, fromLocationId: warehouseLoc, toLocationId: vanLoc, reason: 'Loading' }).expect(201);
      await move(installer, { itemId: panelId, quantity: 2, fromLocationId: warehouseLoc, toLocationId: vanLoc, reason: 'Loading' }).expect(201);
      await move(installer, { itemId: blockId, quantity: 1, fromLocationId: warehouseLoc, toLocationId: otherVanLoc, reason: 'x' }).expect(409);
      await move(installer, { itemId: blockId, quantity: 1, fromLocationId: null, toLocationId: vanLoc, reason: 'x' }).expect(409);
      await move(otherInstaller, { itemId: blockId, quantity: 1, fromLocationId: vanLoc, toLocationId: warehouseLoc, reason: 'x' }).expect(409);
      expect(await level(warehouseLoc, blockId)).toBe(12);
      expect(await level(vanLoc, blockId)).toBe(8);
    });

    it('corrects stock after a count', async () => {
      const res = await t.http().post('/api/stock/counts').set('Cookie', planner).send({ locationId: warehouseLoc, itemId: blockId, countedQuantity: 11, reason: 'one broken' }).expect(201);
      expect(res.body).toMatchObject({ quantity: 1, fromLocationId: warehouseLoc, toLocationId: null, reason: 'Inventory count: one broken' });
      expect(await level(warehouseLoc, blockId)).toBe(11);
      await t.http().post('/api/stock/counts').set('Cookie', installer).send({ locationId: vanLoc, itemId: blockId, countedQuantity: 0 }).expect(403);
    });
  });

  describe('materials follow the work', () => {
    let projectId: string, siteLoc: () => Promise<string>;

    const execute = async (jobId: string) => {
      await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', planner).send({ toStatusId: status('PLANNED') }).expect(200);
      await t.db.update(s.jobs).set({ assignedInstallerId: installerId, plannedDate: '2026-12-08' }).where(eq(s.jobs.id, jobId));
      await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', installer).send({ toStatusId: status('IN_PROGRESS') }).expect(200);
      await t.db.insert(s.jobPhotos).values({ jobId, storageKey: `p/${jobId}.jpg`, contentType: 'image/jpeg', uploadedById: installerId });
      await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', installer).send({ toStatusId: status('FINISHED') }).expect(200);
    };
    const lastJob = async () => {
      const project = (await t.http().get(`/api/projects/${projectId}`).set('Cookie', agent)).body;
      return project.jobs.at(-1).id as string;
    };

    it('moves install materials from the van to the site', async () => {
      projectId = (
        await t
          .http()
          .post('/api/projects')
          .set('Cookie', agent)
          .send({ street: 'Kerkstraat', houseNumber: '1', postalCode: '9000', city: 'Gent', purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') })
          .expect(201)
      ).body.id;
      await t
        .http()
        .post(`/api/projects/${projectId}/advertisements`)
        .set('Cookie', agent)
        .send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: panelId, methodId, groundTypeId: ref('ground-types', 'PAVEMENT') })
        .expect(201);
      const install = await lastJob();

      // The planner swaps the drill for a second panel line… then sets it back as it was.
      await t.http().put(`/api/jobs/${install}/items`).set('Cookie', agent).send([]).expect(403);
      const job = (await t.http().get(`/api/jobs/${install}`).set('Cookie', planner)).body;
      const lines = job.items.map((i: { itemId: string; direction: string; quantity: number }) => ({ itemId: i.itemId, direction: i.direction, quantity: i.quantity }));
      await t.http().put(`/api/jobs/${install}/items`).set('Cookie', planner).send(lines).expect(200);

      await execute(install);
      const locations = (await t.http().get('/api/stock/locations').set('Cookie', planner)).body as { id: string; projectId: string | null }[];
      siteLoc = async () => locations.find((l) => l.projectId === projectId)!.id;

      expect(await level(vanLoc, blockId)).toBe(4);
      expect(await level(vanLoc, panelId)).toBe(1);
      expect(await level(await siteLoc(), blockId)).toBe(4);
      expect(await level(await siteLoc(), panelId)).toBe(1);
      expect(await level(vanLoc, drillId)).toBe(0); // tools don't move

      // Too late to change the materials now.
      await t.http().put(`/api/jobs/${install}/items`).set('Cookie', planner).send([]).expect(409);
      const movements = (await t.http().get(`/api/stock/movements?jobId=${install}`).set('Cookie', planner)).body;
      expect(movements).toHaveLength(2);

      // Finished without a confirmed list: the plan was booked, nothing deviates.
      const done = (await t.http().get(`/api/jobs/${install}`).set('Cookie', planner)).body;
      expect(done.items.map((i: { usedQuantity: number | null }) => i.usedQuantity)).toEqual([null, null, null]);
      expect(done.materialDeviates).toBe(false);
    });

    it('brings materials back to the van on removal', async () => {
      await t.http().post(`/api/projects/${projectId}/close`).set('Cookie', agent).expect(200);
      await execute(await lastJob());
      expect(await level(await siteLoc(), blockId)).toBe(0);
      expect(await level(await siteLoc(), panelId)).toBe(0);
      expect(await level(vanLoc, blockId)).toBe(8);
      expect(await level(vanLoc, panelId)).toBe(2);
    });
  });

  describe('the installer confirms what was used', () => {
    let projectId: string, tapeId: string, otherPanelId: string;
    type Line = { itemId: string; direction: string; quantity: number; usedQuantity: number | null; sku: string };
    const finish = (jobId: string, body: object, cookie = installer) =>
      t
        .http()
        .post(`/api/jobs/${jobId}/status`)
        .set('Cookie', cookie)
        .send({ toStatusId: status('FINISHED'), ...body });
    const start = async (jobId: string) => {
      await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', planner).send({ toStatusId: status('PLANNED') }).expect(200);
      await t.db.update(s.jobs).set({ assignedInstallerId: installerId, plannedDate: '2026-12-09' }).where(eq(s.jobs.id, jobId));
      await t.http().post(`/api/jobs/${jobId}/status`).set('Cookie', installer).send({ toStatusId: status('IN_PROGRESS') }).expect(200);
      await t.db.insert(s.jobPhotos).values({ jobId, storageKey: `p/${jobId}.jpg`, contentType: 'image/jpeg', uploadedById: installerId });
    };
    const lastJob = async () => (await t.http().get(`/api/projects/${projectId}`).set('Cookie', agent)).body.jobs.at(-1).id as string;
    const movements = async (jobId: string) =>
      ((await t.http().get(`/api/stock/movements?jobId=${jobId}`).set('Cookie', planner)).body as { itemId: string; quantity: number; fromLocationId: string | null; toLocationId: string | null }[])
        .map((m) => `${m.quantity} ${m.itemId === blockId ? 'BLOCK' : m.itemId === panelId ? 'A-PANEL' : m.itemId === tapeId ? 'TAPE' : m.itemId}`)
        .sort();

    beforeAll(async () => {
      tapeId = (await t.http().post('/api/items').set('Cookie', admin).send({ sku: 'TAPE', name: 'Tape', kind: 'MATERIAL', unitPriceCents: 150 }).expect(201)).body.id;
      otherPanelId = (await t.db.select().from(s.items).where(eq(s.items.sku, 'B-PANEL')))[0].id;
      projectId = (
        await t
          .http()
          .post('/api/projects')
          .set('Cookie', agent)
          .send({ street: 'Veldstraat', houseNumber: '2', postalCode: '9000', city: 'Gent', purposeId: ref('purposes', 'FOR_SALE'), realEstateTypeId: ref('real-estate-types', 'HOUSE') })
          .expect(201)
      ).body.id;
      await t
        .http()
        .post(`/api/projects/${projectId}/advertisements`)
        .set('Cookie', agent)
        .send({ typeId: ref('advertisement-types', 'BILLBOARD'), billboardId: panelId, methodId, groundTypeId: ref('ground-types', 'PAVEMENT') })
        .expect(201);
    });

    it('refuses the list on another move, tools, other companies’ materials and other installers’ jobs', async () => {
      const install = await lastJob();
      await t.http().post(`/api/jobs/${install}/status`).set('Cookie', planner).send({ toStatusId: status('PLANNED'), usedItems: [] }).expect(400);
      await start(install);

      await finish(install, { usedItems: [{ itemId: drillId, direction: 'OUT', quantity: 1 }] }).expect(400);
      await finish(install, { usedItems: [{ itemId: otherPanelId, direction: 'OUT', quantity: 1 }] }).expect(400);
      await finish(install, { usedItems: [{ itemId: blockId, direction: 'OUT', quantity: -1 }] }).expect(400);
      await finish(install, { usedItems: [{ itemId: blockId, direction: 'OUT', quantity: 1 }] }, otherInstaller).expect(404);
      expect(await movements(install)).toEqual([]);
    });

    it('books the confirmed quantities and an added material, and keeps the plan beside them', async () => {
      const install = await lastJob();
      const vanBlocks = await level(vanLoc, blockId);
      await finish(install, {
        usedItems: [
          { itemId: blockId, direction: 'OUT', quantity: 3 },
          { itemId: panelId, direction: 'OUT', quantity: 1 },
          { itemId: tapeId, direction: 'OUT', quantity: 2 },
        ],
      }).expect(200);

      expect(await movements(install)).toEqual(['1 A-PANEL', '2 TAPE', '3 BLOCK']);
      expect(await level(vanLoc, blockId)).toBe(vanBlocks - 3);

      const job = (await t.http().get(`/api/jobs/${install}`).set('Cookie', planner)).body;
      const lines = Object.fromEntries((job.items as Line[]).map((l) => [l.sku, [l.quantity, l.usedQuantity]]));
      expect(lines).toEqual({ BLOCK: [4, 3], 'A-PANEL': [1, 1], TAPE: [0, 2], DRILL: [1, null] });
      expect(job.materialDeviates).toBe(true);
      const list = (await t.http().get(`/api/jobs?phases=WORK_DONE&projectId=${projectId}`).set('Cookie', planner)).body.items;
      expect(list[0].materialDeviates).toBe(true);

      // Billing keeps the plan: the added tape is not a material line of the price.
      expect(job.price.materials.map((m: { sku: string }) => m.sku)).not.toContain('TAPE');
    });

    it('books what was brought back; a planned line left out of the list was not used', async () => {
      await t.http().post(`/api/projects/${projectId}/close`).set('Cookie', agent).expect(200);
      const removal = await lastJob();
      await start(removal);
      await finish(removal, { usedItems: [{ itemId: blockId, direction: 'IN', quantity: 2 }] }).expect(200);
      expect(await movements(removal)).toEqual(['2 BLOCK']);
      const job = (await t.http().get(`/api/jobs/${removal}`).set('Cookie', planner)).body;
      const lines = Object.fromEntries((job.items as Line[]).map((l) => [l.sku, [l.direction, l.quantity, l.usedQuantity]]));
      expect(lines).toMatchObject({ BLOCK: ['IN', 4, 2], 'A-PANEL': ['IN', 1, 0] });
    });
  });
});
