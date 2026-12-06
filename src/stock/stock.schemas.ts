import { z } from 'zod';
import { latLngSchema } from '../common/geo.js';
import { addressSchema } from '../companies/companies.schemas.js';

export const createWarehouseSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  ...addressSchema.shape,
  location: latLngSchema.nullable().optional(),
  active: z.boolean().optional(),
});
export type CreateWarehouse = z.infer<typeof createWarehouseSchema>;
export const updateWarehouseSchema = createWarehouseSchema.partial();
export type UpdateWarehouse = z.infer<typeof updateWarehouseSchema>;

export const createVanSchema = z.strictObject({
  licensePlate: z.string().trim().min(1).max(20).toUpperCase(),
  name: z.string().trim().max(100).nullable().optional(),
  installerId: z.uuid().nullable().optional(),
  /** Home base: where the van starts and ends the day. */
  ...addressSchema.shape,
  location: latLngSchema.nullable().optional(),
  capacityLiters: z.number().positive().max(100_000),
  maxPayloadKg: z.number().positive().max(100_000),
  active: z.boolean().optional(),
});
export type CreateVan = z.infer<typeof createVanSchema>;
export const updateVanSchema = createVanSchema.partial();
export type UpdateVan = z.infer<typeof updateVanSchema>;

export const levelsQuerySchema = z.strictObject({
  locationId: z.uuid().optional(),
  itemId: z.uuid().optional(),
  /** Include items at zero. */
  includeEmpty: z.stringbool().optional(),
});
export type LevelsQuery = z.infer<typeof levelsQuerySchema>;

export const movementsQuerySchema = z.strictObject({
  itemId: z.uuid().optional(),
  locationId: z.uuid().optional(),
  jobId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  /** Movements before this one (the last id of the previous page). */
  before: z.uuid().optional(),
});
export type MovementsQuery = z.infer<typeof movementsQuerySchema>;

export const moveSchema = z
  .strictObject({
    itemId: z.uuid(),
    quantity: z.number().positive().max(100_000),
    /** Null = comes from outside (purchase, production). */
    fromLocationId: z.uuid().nullable(),
    /** Null = leaves stock (used up, broken, lost). */
    toLocationId: z.uuid().nullable(),
    reason: z.string().trim().min(1).max(500),
  })
  .refine((m) => m.fromLocationId !== null || m.toLocationId !== null, 'From or to is required')
  .refine((m) => m.fromLocationId !== m.toLocationId, 'From and to must differ');
export type Move = z.infer<typeof moveSchema>;

export const countSchema = z.strictObject({
  locationId: z.uuid(),
  itemId: z.uuid(),
  countedQuantity: z.number().min(0).max(1_000_000),
  reason: z.string().trim().max(500).optional(),
});
export type Count = z.infer<typeof countSchema>;
