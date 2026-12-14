import { and, asc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { normalizeEmail } from '../../auth/users.repository.js';
import { toLatLng, toPoint } from '../../common/geo.js';
import { items, stockLevels, stockLocations, users, vans, warehouses } from '../../db/schema.js';
import { createVanSchema, createWarehouseSchema } from '../../stock/stock.schemas.js';
import { defineSection, ImportProblem } from '../transfer.types.js';

// ---------------------------------------------------------------- warehouses and vans

const warehouseRow = createWarehouseSchema.extend({ type: z.literal('warehouse') });
const vanRow = createVanSchema.omit({ installerId: true }).extend({
  type: z.literal('van'),
  /** The installer who drives it, by e-mail address. */
  installer: z.email().max(320).transform(normalizeEmail).nullable().optional(),
});
const fleetRow = z.discriminatedUnion('type', [warehouseRow, vanRow]);
type FleetRow = z.infer<typeof fleetRow>;

/** Warehouses (by name) and vans (by license plate), each with its stock location. */
export const fleetSection = defineSection<FleetRow>({
  roles: ['ADMIN'],
  row: fleetRow,
  key: (r) => (r.type === 'warehouse' ? `warehouse:${r.name}` : `van:${r.licensePlate}`),
  async export(db, refs) {
    const [ws, vs] = await Promise.all([
      db.select().from(warehouses).orderBy(asc(warehouses.name)),
      db.select().from(vans).orderBy(asc(vans.licensePlate)),
    ]);
    const address = (a: (typeof ws)[number] | (typeof vs)[number]) => ({
      street: a.street,
      houseNumber: a.houseNumber,
      box: a.box,
      postalCode: a.postalCode,
      city: a.city,
      country: a.country,
      location: toLatLng(a.location),
    });
    return [
      ...ws.map((w) => ({ type: 'warehouse' as const, name: w.name, ...address(w), active: w.active })),
      ...(await Promise.all(
        vs.map(async (v) => ({
          type: 'van' as const,
          licensePlate: v.licensePlate,
          name: v.name,
          installer: await refs.optionalKey('users', v.installerId),
          ...address(v),
          capacityLiters: v.capacityLiters,
          maxPayloadKg: v.maxPayloadKg,
          active: v.active,
        })),
      )),
    ];
  },
  async apply({ tx, refs, services }, row, existing) {
    if (row.type === 'warehouse') {
      const { type: _type, location, ...fields } = row;
      const values = { ...fields, ...(location !== undefined && { location: toPoint(location) }) };
      if (existing) {
        await tx.update(warehouses).set(values).where(eq(warehouses.id, await refs.id('warehouses', row.name)));
      } else {
        const [w] = await tx.insert(warehouses).values(values).returning({ id: warehouses.id });
        await services.stock.locationOf(tx, { warehouseId: w.id });
      }
      return;
    }
    const { type: _type, location, installer, ...fields } = row;
    let installerId: string | null | undefined = installer;
    if (installer) {
      const [driver] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, installer), eq(users.role, 'INSTALLER'), eq(users.active, true)));
      if (!driver) throw new ImportProblem(`installer: no active installer with e-mail "${installer}"`);
      const [other] = await tx
        .select({ plate: vans.licensePlate })
        .from(vans)
        .where(and(eq(vans.installerId, driver.id), ne(vans.licensePlate, row.licensePlate)));
      if (other) throw new ImportProblem(`installer: ${installer} already drives van ${other.plate}`);
      installerId = driver.id;
    }
    const values = { ...fields, ...(installerId !== undefined && { installerId }), ...(location !== undefined && { location: toPoint(location) }) };
    if (existing) {
      await tx.update(vans).set(values).where(eq(vans.licensePlate, row.licensePlate));
    } else {
      const [v] = await tx.insert(vans).values(values).returning({ id: vans.id });
      await services.stock.locationOf(tx, { vanId: v.id });
    }
  },
});

// ---------------------------------------------------------------- stock levels

const stockRow = z
  .strictObject({
    /** A warehouse name … */
    warehouse: z.string().trim().min(1).optional(),
    /** … or a van's license plate. */
    van: z.string().trim().min(1).toUpperCase().optional(),
    sku: z.string().trim().min(1).max(60),
    quantity: z.number().min(0).max(1_000_000),
  })
  .refine((r) => (r.warehouse === undefined) !== (r.van === undefined), { message: 'Give either a warehouse or a van' });
type StockRow = z.infer<typeof stockRow>;

/**
 * Stock per warehouse and van. An upload is an inventory count: each row books the difference
 * with the current quantity as a movement, as counting in the screen does.
 */
export const stockSection = defineSection<StockRow>({
  roles: ['ADMIN', 'PLANNER'],
  row: stockRow,
  key: (r) => `${r.warehouse !== undefined ? `warehouse:${r.warehouse}` : `van:${r.van}`} | ${r.sku}`,
  async export(db) {
    const rows = await db
      .select({ warehouse: warehouses.name, van: vans.licensePlate, sku: items.sku, quantity: stockLevels.quantity })
      .from(stockLevels)
      .innerJoin(stockLocations, eq(stockLocations.id, stockLevels.locationId))
      .innerJoin(items, eq(items.id, stockLevels.itemId))
      .leftJoin(warehouses, eq(warehouses.id, stockLocations.warehouseId))
      .leftJoin(vans, eq(vans.id, stockLocations.vanId))
      .where(and(ne(stockLocations.type, 'SITE'), ne(stockLevels.quantity, 0)));
    return rows
      .map((r): StockRow => ({ ...(r.warehouse !== null ? { warehouse: r.warehouse } : { van: r.van! }), sku: r.sku, quantity: r.quantity }))
      .sort((a, b) => (a.warehouse ?? `~${a.van}`).localeCompare(b.warehouse ?? `~${b.van}`) || a.sku.localeCompare(b.sku));
  },
  async apply({ tx, refs, actor, services }, row) {
    const locationId =
      row.warehouse !== undefined
        ? await services.stock.locationOf(tx, { warehouseId: await refs.id('warehouses', row.warehouse) })
        : await services.stock.locationOf(tx, { vanId: await refs.id('vans', row.van!) });
    const itemId = await refs.id('items', row.sku);
    await services.stock.countIn(tx, actor, { locationId, itemId, countedQuantity: row.quantity, reason: 'uploaded file' });
  },
});
