import { z } from 'zod';
import { locale } from '../db/schema.js';

const addressFields = {
  street: z.string().trim().min(1).max(200),
  houseNumber: z.string().trim().min(1).max(20),
  box: z.string().trim().max(20).nullable().optional(),
  postalCode: z.string().trim().min(1).max(20),
  city: z.string().trim().min(1).max(100),
  country: z.string().trim().length(2).toUpperCase().optional(),
};
export const addressSchema = z.object(addressFields);

/** What an immo company's own admin may change. */
export const brandingSchema = z.strictObject({
  billingEmail: z.email().nullable().optional(),
  logoUrl: z.url({ protocol: /^https$/ }).nullable().optional(),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  defaultLocale: z.enum(locale.enumValues).optional(),
});

export const createCompanySchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  vatNumber: z.string().trim().max(30).nullable().optional(),
  ...addressFields,
  ...brandingSchema.shape,
});
export type CreateCompany = z.infer<typeof createCompanySchema>;

export const updateCompanySchema = createCompanySchema.extend({ active: z.boolean() }).partial();
export type UpdateCompany = z.infer<typeof updateCompanySchema>;
