import { z } from 'zod';

/**
 * The settings the app understands, with the shape of their value. Values live in the
 * `settings` table and are changed in the app; `initial` is only what a new installation
 * is seeded with.
 */
export const SETTING_DEFINITIONS = {
  timeZone: {
    schema: z.string().refine((tz) => Intl.supportedValuesOf('timeZone').includes(tz), 'Unknown time zone'),
    initial: 'Europe/Brussels',
  },
  /** ISO weekdays (1 = Monday … 7 = Sunday) that count for deadlines. */
  workingWeekdays: {
    schema: z.array(z.int().min(1).max(7)).min(1),
    initial: [1, 2, 3, 4, 5],
  },
  vatPercent: { schema: z.number().min(0).max(100), initial: 21 },
  /** Every invoice period, one invoice per immo company. */
  invoicePeriod: { schema: z.enum(['WEEK', 'MONTH', 'QUARTER']), initial: 'MONTH' },
  invoiceDueDays: { schema: z.int().min(0), initial: 30 },
  /** Estimated duration of a job whose type and installation method give none. */
  defaultJobMinutes: { schema: z.int().min(1), initial: 30 },
} as const;

export type SettingKey = keyof typeof SETTING_DEFINITIONS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTING_DEFINITIONS)[K]['schema']>;
