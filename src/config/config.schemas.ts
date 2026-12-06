import { z } from 'zod';
import { userRole } from '../db/schema.js';

export const uuidSchema = z.uuid();

export const transitionSchema = z.strictObject({
  fromStatusId: z.uuid(),
  toStatusId: z.uuid(),
  allowedRoles: z.array(z.enum(userRole.enumValues)).max(5),
  requiresPhoto: z.boolean().optional(),
  requiresComment: z.boolean().optional(),
  autoAfterWorkingDays: z.int().min(0).max(250).nullable().optional(),
});
export type TransitionInput = z.infer<typeof transitionSchema>;
export const transitionUpdateSchema = transitionSchema.omit({ fromStatusId: true, toStatusId: true }).partial();
export type TransitionUpdate = z.infer<typeof transitionUpdateSchema>;

export const isoDateSchema = z.iso.date();
export const holidaySchema = z.strictObject({
  label: z.strictObject({
    nl: z.string().trim().min(1).max(200),
    fr: z.string().trim().min(1).max(200),
    en: z.string().trim().min(1).max(200),
  }),
});
export type HolidayInput = z.infer<typeof holidaySchema>;

export const settingValueSchema = z.strictObject({ value: z.unknown() });
