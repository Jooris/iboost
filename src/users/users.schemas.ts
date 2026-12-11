import { z } from 'zod';
import { locale, userRole } from '../db/schema.js';

/** A phone number as people write it: digits, spaces, + ( ) . / -; at least 6 digits. */
export const phoneSchema = z
  .string()
  .trim()
  .max(40)
  .regex(/^\+?[0-9 ()./-]+$/, 'Only digits, spaces and + ( ) . / -')
  .refine((v) => v.replace(/\D/g, '').length >= 6, 'At least 6 digits');

export const createUserSchema = z.strictObject({
  email: z.email().max(320),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: phoneSchema.nullable().optional(),
  role: z.enum(userRole.enumValues),
  locale: z.enum(locale.enumValues).optional(),
  /** Required for immo roles; for an immo company admin, always their own company. */
  immoCompanyId: z.uuid().nullable().optional(),
});
export type CreateUser = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .strictObject({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    phone: phoneSchema.nullable(),
    role: z.enum(userRole.enumValues),
    locale: z.enum(locale.enumValues),
    active: z.boolean(),
  })
  .partial();
export type UpdateUser = z.infer<typeof updateUserSchema>;

export const listUsersSchema = z.strictObject({
  immoCompanyId: z.uuid().optional(),
  role: z.enum(userRole.enumValues).optional(),
  active: z.stringbool().optional(),
});
export type ListUsers = z.infer<typeof listUsersSchema>;

/** What every user changes about themselves. */
export const ownProfileSchema = z
  .strictObject({
    phone: phoneSchema.nullable(),
    locale: z.enum(locale.enumValues),
  })
  .partial();
export type OwnProfile = z.infer<typeof ownProfileSchema>;
