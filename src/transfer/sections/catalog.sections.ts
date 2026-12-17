import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { createBillboardSchema } from '../../billboards/billboards.schemas.js';
import { createItemSchema, createMethodSchema } from '../../catalog/catalog.schemas.js';
import { installationMethods, items, methodGroundTypes, methodItems, methodRealEstateTypes, priceListEntries } from '../../db/schema.js';
import { defineSection, ImportProblem } from '../transfer.types.js';

const ADMIN = ['ADMIN'] as const;
const code = z.string().trim().min(1).max(50);
const name = z.string().trim().min(1).max(200);
const sorted = (values: string[]) => [...new Set(values)].sort();

// ---------------------------------------------------------------- items

const itemRow = createItemSchema
  .omit({ categoryId: true, immoCompanyId: true, purposeId: true, advertisementTypeId: true })
  .extend({
    category: code.nullable().optional(),
    /** The immo company of a branded item, by name; null = generic. */
    company: name.nullable().optional(),
    purpose: code.nullable().optional(),
    advertisementType: code.nullable().optional(),
  });
type ItemRow = z.infer<typeof itemRow>;

export const itemsSection = defineSection<ItemRow>({
  roles: ADMIN,
  row: itemRow,
  key: (r) => r.sku,
  async export(db, refs) {
    // Billboards have their own screen and file.
    const rows = await db.select().from(items).where(eq(items.isBillboard, false)).orderBy(asc(items.sku));
    return Promise.all(
      rows.map(async (i) => ({
        sku: i.sku,
        name: i.name,
        kind: i.kind,
        category: await refs.optionalKey('item-categories', i.categoryId),
        company: await refs.optionalKey('companies', i.immoCompanyId),
        purpose: await refs.optionalKey('purposes', i.purposeId),
        advertisementType: await refs.optionalKey('advertisement-types', i.advertisementTypeId),
        isSignedSticker: i.isSignedSticker,
        locale: i.locale,
        widthCm: i.widthCm,
        heightCm: i.heightCm,
        unit: i.unit,
        volumeLiters: i.volumeLiters,
        weightKg: i.weightKg,
        unitPriceCents: i.unitPriceCents,
        active: i.active,
      })),
    );
  },
  async apply({ tx, refs }, { category, company, purpose, advertisementType, ...fields }, existing) {
    const values = {
      ...fields,
      categoryId: await refs.optionalId('item-categories', category),
      immoCompanyId: await refs.optionalId('companies', company),
      purposeId: await refs.optionalId('purposes', purpose),
      advertisementTypeId: await refs.optionalId('advertisement-types', advertisementType),
    };
    if (existing) await tx.update(items).set(values).where(eq(items.sku, fields.sku));
    else {
      const [billboard] = await tx.select({ id: items.id }).from(items).where(and(eq(items.sku, fields.sku), eq(items.isBillboard, true)));
      if (billboard) throw new ImportProblem(`"${fields.sku}" is a billboard: change it in the billboards file`);
      await tx.insert(items).values(values);
    }
  },
});

// ---------------------------------------------------------------- billboards (pictures are not in the file)

const billboardRow = createBillboardSchema
  .omit({ immoCompanyId: true, advertisementTypeId: true, purposeId: true, realEstateTypeId: true })
  .extend({
    company: name,
    advertisementType: code.nullable().optional(),
    purpose: code.nullable().optional(),
    realEstateType: code.nullable().optional(),
  });
type BillboardRow = z.infer<typeof billboardRow>;

export const billboardsSection = defineSection<BillboardRow>({
  roles: ADMIN,
  row: billboardRow,
  key: (r) => r.sku,
  async export(db, refs) {
    const rows = await db.select().from(items).where(eq(items.isBillboard, true)).orderBy(asc(items.sku));
    return Promise.all(
      rows.map(async (b) => ({
        sku: b.sku,
        name: b.name,
        company: await refs.key('companies', b.immoCompanyId!),
        advertisementType: await refs.optionalKey('advertisement-types', b.advertisementTypeId),
        purpose: await refs.optionalKey('purposes', b.purposeId),
        realEstateType: await refs.optionalKey('real-estate-types', b.realEstateTypeId),
        widthCm: b.widthCm ?? 1,
        heightCm: b.heightCm ?? 1,
        volumeLiters: b.volumeLiters,
        weightKg: b.weightKg,
        unitPriceCents: b.unitPriceCents,
        active: b.active,
      })),
    );
  },
  async apply({ tx, refs }, { company, advertisementType, purpose, realEstateType, ...fields }, existing) {
    const values = {
      ...fields,
      immoCompanyId: await refs.id('companies', company),
      advertisementTypeId: await refs.optionalId('advertisement-types', advertisementType),
      purposeId: await refs.optionalId('purposes', purpose),
      realEstateTypeId: await refs.optionalId('real-estate-types', realEstateType),
    };
    const [item] = await tx.select({ isBillboard: items.isBillboard }).from(items).where(eq(items.sku, fields.sku));
    if (item && !item.isBillboard) throw new ImportProblem(`"${fields.sku}" is an item, not a billboard`);
    if (existing) await tx.update(items).set(values).where(eq(items.sku, fields.sku));
    else await tx.insert(items).values({ ...values, kind: 'MATERIAL', isBillboard: true });
  },
});

// ---------------------------------------------------------------- installation methods

const methodItemRow = z.strictObject({
  sku: z.string().trim().min(1).max(60),
  quantity: z.number().positive().max(10_000),
  returnedOnRemoval: z.boolean().default(false),
});

const methodRow = createMethodSchema
  .omit({ advertisementTypeId: true, groundTypeIds: true, realEstateTypeIds: true, items: true })
  .extend({
    advertisementType: code,
    groundTypes: z.array(code).min(1).transform(sorted).optional(),
    /** Empty: suits every real-estate type. */
    realEstateTypes: z.array(code).transform(sorted).optional(),
    /** Bill of materials and tools. */
    items: z
      .array(methodItemRow)
      .transform((bom) => [...bom].sort((a, b) => a.sku.localeCompare(b.sku)))
      .optional(),
  });
type MethodRow = z.infer<typeof methodRow>;

export const methodsSection = defineSection<MethodRow>({
  roles: ADMIN,
  row: methodRow,
  key: (r) => r.code,
  async export(db, refs) {
    const [methods, grounds, estates, bom] = await Promise.all([
      db.select().from(installationMethods).orderBy(asc(installationMethods.code)),
      db.select().from(methodGroundTypes),
      db.select().from(methodRealEstateTypes),
      db.select().from(methodItems),
    ]);
    return Promise.all(
      methods.map(async (m) => ({
        code: m.code,
        label: m.label,
        description: m.description,
        advertisementType: await refs.key('advertisement-types', m.advertisementTypeId),
        maxWidthCm: m.maxWidthCm,
        maxHeightCm: m.maxHeightCm,
        installMinutes: m.installMinutes,
        removeMinutes: m.removeMinutes,
        serviceMinutes: m.serviceMinutes,
        active: m.active,
        groundTypes: sorted(await Promise.all(grounds.filter((g) => g.methodId === m.id).map((g) => refs.key('ground-types', g.groundTypeId)))),
        realEstateTypes: sorted(await Promise.all(estates.filter((e) => e.methodId === m.id).map((e) => refs.key('real-estate-types', e.realEstateTypeId)))),
        items: (
          await Promise.all(
            bom
              .filter((b) => b.methodId === m.id)
              .map(async (b) => ({ sku: await refs.key('items', b.itemId), quantity: b.quantity, returnedOnRemoval: b.returnedOnRemoval })),
          )
        ).sort((a, b) => a.sku.localeCompare(b.sku)),
      })),
    );
  },
  async apply({ tx, refs }, { advertisementType, groundTypes, realEstateTypes, items: bom, ...fields }, existing) {
    if (!existing && !groundTypes) throw new ImportProblem('groundTypes: required for a new method');
    const values = { ...fields, advertisementTypeId: await refs.id('advertisement-types', advertisementType) };
    const [{ id: methodId }] = existing
      ? await tx.update(installationMethods).set(values).where(eq(installationMethods.code, fields.code)).returning({ id: installationMethods.id })
      : await tx.insert(installationMethods).values(values).returning({ id: installationMethods.id });
    if (groundTypes) {
      const ids = await Promise.all(groundTypes.map((c) => refs.id('ground-types', c)));
      await tx.delete(methodGroundTypes).where(eq(methodGroundTypes.methodId, methodId));
      await tx.insert(methodGroundTypes).values(ids.map((groundTypeId) => ({ methodId, groundTypeId })));
    }
    if (realEstateTypes) {
      const ids = await Promise.all(realEstateTypes.map((c) => refs.id('real-estate-types', c)));
      await tx.delete(methodRealEstateTypes).where(eq(methodRealEstateTypes.methodId, methodId));
      if (ids.length) await tx.insert(methodRealEstateTypes).values(ids.map((realEstateTypeId) => ({ methodId, realEstateTypeId })));
    }
    if (bom) {
      const lines = await Promise.all(bom.map(async ({ sku, ...line }) => ({ ...line, methodId, itemId: await refs.id('items', sku) })));
      await tx.delete(methodItems).where(eq(methodItems.methodId, methodId));
      if (lines.length) await tx.insert(methodItems).values(lines);
    }
  },
});

// ---------------------------------------------------------------- price list

const priceRow = z
  .strictObject({
    /** The immo company, by name; null = the ImmoBoost default price. */
    company: name.nullable().default(null),
    jobType: code,
    advertisementType: code,
    priceCents: z.int().min(0).max(100_000_000),
    validFrom: z.iso.date(),
    /** Last day it applies; null = until further notice. */
    validTo: z.iso.date().nullable().optional(),
  })
  .refine((p) => !p.validTo || p.validTo >= p.validFrom, { path: ['validTo'], message: 'validTo must not be before validFrom' });
type PriceRow = z.infer<typeof priceRow>;

export const pricingSection = defineSection<PriceRow>({
  roles: ADMIN,
  row: priceRow,
  key: (r) => `${r.company ?? '(default)'} | ${r.jobType} | ${r.advertisementType} | ${r.validFrom}`,
  async export(db, refs) {
    const rows = await db.select().from(priceListEntries);
    const out = await Promise.all(
      rows.map(async (p) => ({
        company: await refs.optionalKey('companies', p.immoCompanyId),
        jobType: await refs.key('job-types', p.jobTypeId),
        advertisementType: await refs.key('advertisement-types', p.advertisementTypeId),
        priceCents: p.priceCents,
        validFrom: p.validFrom,
        validTo: p.validTo,
      })),
    );
    return out.sort(
      (a, b) =>
        (a.company ?? '').localeCompare(b.company ?? '') ||
        a.jobType.localeCompare(b.jobType) ||
        a.advertisementType.localeCompare(b.advertisementType) ||
        a.validFrom.localeCompare(b.validFrom),
    );
  },
  async apply({ tx, refs }, row, existing) {
    const immoCompanyId = row.company === null ? null : await refs.id('companies', row.company);
    const jobTypeId = await refs.id('job-types', row.jobType);
    const advertisementTypeId = await refs.id('advertisement-types', row.advertisementType);
    const values = { priceCents: row.priceCents, ...(row.validTo !== undefined && { validTo: row.validTo }) };
    if (existing) {
      await tx
        .update(priceListEntries)
        .set(values)
        .where(
          and(
            immoCompanyId === null ? isNull(priceListEntries.immoCompanyId) : eq(priceListEntries.immoCompanyId, immoCompanyId),
            eq(priceListEntries.jobTypeId, jobTypeId),
            eq(priceListEntries.advertisementTypeId, advertisementTypeId),
            eq(priceListEntries.validFrom, row.validFrom),
          ),
        );
    } else {
      await tx.insert(priceListEntries).values({ immoCompanyId, jobTypeId, advertisementTypeId, validFrom: row.validFrom, ...values });
    }
  },
});
