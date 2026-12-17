import { z } from 'zod';

const size = z.int().min(1).max(10_000);

/** A billboard: the board an advertisement puts on site. Its picture is uploaded separately. */
export const createBillboardSchema = z.strictObject({
  /** The billboard's code; also its SKU in stock. */
  sku: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(200),
  /** The customer (immo company) it belongs to. */
  immoCompanyId: z.uuid(),
  /** What kind of board it is (billboard, banner…); null = any. */
  advertisementTypeId: z.uuid().nullable().optional(),
  /** For sale, for rent…; null = generic. */
  purposeId: z.uuid().nullable().optional(),
  /** House, apartment…; null = generic. */
  realEstateTypeId: z.uuid().nullable().optional(),
  widthCm: size,
  heightCm: size,
  volumeLiters: z.number().min(0).max(100_000).optional(),
  weightKg: z.number().min(0).max(100_000).optional(),
  unitPriceCents: z.int().min(0).nullable().optional(),
  active: z.boolean().optional(),
});
export type CreateBillboard = z.infer<typeof createBillboardSchema>;
export const updateBillboardSchema = createBillboardSchema.partial();
export type UpdateBillboard = z.infer<typeof updateBillboardSchema>;

export const listBillboardsSchema = z.strictObject({
  /** Comma-separated company ids. */
  immoCompanyIds: z
    .string()
    .transform((v) => v.split(',').filter(Boolean))
    .pipe(z.array(z.uuid()).max(200))
    .optional(),
  advertisementTypeId: z.uuid().optional(),
  purposeId: z.uuid().optional(),
  realEstateTypeId: z.uuid().optional(),
  /** active (default) = only active ones, inactive, or all. */
  state: z.enum(['active', 'inactive', 'all']).default('active'),
  /** SKU or name. */
  q: z.string().trim().min(1).max(100).optional(),
});
export type ListBillboards = z.infer<typeof listBillboardsSchema>;

/** The billboards a new advertisement on this project may use. */
export const matchingBillboardsSchema = z.strictObject({
  projectId: z.uuid(),
  advertisementTypeId: z.uuid(),
  /** Defaults to the project's. */
  purposeId: z.uuid().optional(),
});
export type MatchingBillboards = z.infer<typeof matchingBillboardsSchema>;

/** Types a picture may have, recognised from the file's bytes (not its name). */
export const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/avif'];
export const MAX_PICTURE_BYTES = 20 * 1024 * 1024;
