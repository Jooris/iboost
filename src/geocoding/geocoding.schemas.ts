import { z } from 'zod';
import { locale } from '../db/schema.js';

export const searchAddressSchema = z.strictObject({
  q: z.string().trim().min(3).max(200),
  /** Language of the street and city names (bilingual places have two). */
  lang: z.enum(locale.enumValues).optional(),
  limit: z.coerce.number().int().min(1).max(10).default(6),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});
export type SearchAddress = z.infer<typeof searchAddressSchema>;
