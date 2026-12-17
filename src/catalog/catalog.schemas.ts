import { z } from 'zod';
import { itemKind, locale } from '../db/schema.js';

const labels = z.strictObject({
  nl: z.string().trim().min(1).max(200),
  fr: z.string().trim().min(1).max(200),
  en: z.string().trim().min(1).max(200),
});
const size = z.int().min(1).max(10_000);

export const createItemSchema = z.strictObject({
  sku: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(200),
  kind: z.enum(itemKind.enumValues),
  categoryId: z.uuid().nullable().optional(),
  /** Set for an immo company's branded item; leave out for generic material. */
  immoCompanyId: z.uuid().nullable().optional(),
  purposeId: z.uuid().nullable().optional(),
  advertisementTypeId: z.uuid().nullable().optional(),
  isSignedSticker: z.boolean().optional(),
  locale: z.enum(locale.enumValues).nullable().optional(),
  widthCm: size.nullable().optional(),
  heightCm: size.nullable().optional(),
  unit: z.string().trim().min(1).max(20).optional(),
  volumeLiters: z.number().min(0).max(100_000).optional(),
  weightKg: z.number().min(0).max(100_000).optional(),
  unitPriceCents: z.int().min(0).nullable().optional(),
  active: z.boolean().optional(),
});
export type CreateItem = z.infer<typeof createItemSchema>;
export const updateItemSchema = createItemSchema.partial();
export type UpdateItem = z.infer<typeof updateItemSchema>;

export const listItemsSchema = z.strictObject({
  kind: z.enum(itemKind.enumValues).optional(),
  /** A company id, or "generic" for items of no company. */
  immoCompanyId: z.union([z.uuid(), z.literal('generic')]).optional(),
  advertisementTypeId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  active: z.stringbool().optional(),
  /** true: only billboards; false: everything but billboards (they have their own screen). */
  billboard: z.stringbool().optional(),
  /** SKU or name. */
  q: z.string().trim().min(1).max(100).optional(),
});
export type ListItems = z.infer<typeof listItemsSchema>;

const methodItemSchema = z.strictObject({
  itemId: z.uuid(),
  quantity: z.number().positive().max(10_000),
  returnedOnRemoval: z.boolean().optional(),
});

export const createMethodSchema = z.strictObject({
  code: z
    .string()
    .trim()
    .regex(/^[A-Z][A-Z0-9_]*$/, 'Upper case letters, digits and _')
    .max(50),
  label: labels,
  description: z.string().trim().max(2000).nullable().optional(),
  advertisementTypeId: z.uuid(),
  maxWidthCm: size.nullable().optional(),
  maxHeightCm: size.nullable().optional(),
  installMinutes: z.int().min(1).max(24 * 60),
  removeMinutes: z.int().min(1).max(24 * 60),
  serviceMinutes: z.int().min(1).max(24 * 60),
  active: z.boolean().optional(),
  groundTypeIds: z.array(z.uuid()).min(1),
  /** Empty: suits every real-estate type. */
  realEstateTypeIds: z.array(z.uuid()).optional(),
  /** Bill of materials and tools. */
  items: z.array(methodItemSchema).optional(),
});
export type CreateMethod = z.infer<typeof createMethodSchema>;
export const updateMethodSchema = createMethodSchema.partial();
export type UpdateMethod = z.infer<typeof updateMethodSchema>;

export const suggestMethodsSchema = z.strictObject({
  advertisementTypeId: z.uuid(),
  groundTypeId: z.uuid().optional(),
  realEstateTypeId: z.uuid().optional(),
  widthCm: z.coerce.number().int().min(1).optional(),
  heightCm: z.coerce.number().int().min(1).optional(),
});
export type SuggestMethods = z.infer<typeof suggestMethodsSchema>;
