import { z } from 'zod';

const fields = {
  /** Null = the ImmoBoost default, for companies without their own price. */
  immoCompanyId: z.uuid().nullable(),
  jobTypeId: z.uuid(),
  advertisementTypeId: z.uuid(),
  priceCents: z.int().min(0).max(100_000_000),
  validFrom: z.iso.date(),
  /** Last day it applies; null = until further notice. */
  validTo: z.iso.date().nullable(),
};

const endsAfterStart = (e: { validFrom?: string; validTo?: string | null }) => !e.validFrom || !e.validTo || e.validTo >= e.validFrom;

export const createPriceSchema = z
  .strictObject({ ...fields, immoCompanyId: fields.immoCompanyId.default(null), validTo: fields.validTo.default(null) })
  .refine(endsAfterStart, { message: 'validTo must not be before validFrom', path: ['validTo'] });
export type CreatePrice = z.infer<typeof createPriceSchema>;

export const updatePriceSchema = z.strictObject(fields).partial().refine(endsAfterStart, { message: 'validTo must not be before validFrom', path: ['validTo'] });
export type UpdatePrice = z.infer<typeof updatePriceSchema>;
