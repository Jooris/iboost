import { z } from 'zod';

/** HH:MM, 24-hour clock. */
export const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM');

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
  /** ImmoBoost as it appears on its invoices (PDF) and payment reminders. */
  invoiceIssuerName: { schema: z.string().max(200), initial: 'ImmoBoost' },
  /** Postal address, one line per line. */
  invoiceIssuerAddress: { schema: z.string().max(500), initial: '' },
  invoiceIssuerVatNumber: { schema: z.string().max(50), initial: '' },
  /** Account the customers pay to: printed with the structured communication. */
  invoiceIssuerIban: { schema: z.string().max(50), initial: '' },
  invoiceIssuerBic: { schema: z.string().max(20), initial: '' },
  invoiceIssuerEmail: { schema: z.string().max(200), initial: '' },
  /** Days after a reminder before the late invoices page proposes the next one. */
  reminderIntervalDays: { schema: z.int().min(1).max(90), initial: 14 },
  /** Estimated duration of a job whose type and installation method give none. */
  defaultJobMinutes: { schema: z.int().min(1), initial: 30 },
  /** Working hours of installers without a weekly schedule of their own (on working weekdays). */
  defaultWorkdayStart: { schema: clockTime, initial: '08:00' },
  defaultWorkdayEnd: { schema: clockTime, initial: '16:30' },
  /** Time at a warehouse for loading and unloading. */
  warehouseStopMinutes: { schema: z.int().min(0).max(240), initial: 15 },
  /** How long the planner searches for a better plan. */
  planningTimeLimitSeconds: { schema: z.int().min(1).max(120), initial: 10 },
  /**
   * What one day late costs, per urgency level (Low counts once, Normal twice, …), in minutes
   * of driving: the planner drives this much further to avoid it.
   */
  planningLateDayCostMinutes: { schema: z.int().min(0), initial: 240 },
  /** What leaving a job out of the plan costs, in minutes of driving (on top of lateness). */
  planningUnplannedCostMinutes: { schema: z.int().min(0), initial: 60 },
  /**
   * How long after the last change to an installer's plans their push notification waits, so a
   * planner moving several stops in a row gives one notification. Today and tomorrow go at once.
   */
  pushBundleSeconds: { schema: z.int().min(0).max(3600), initial: 120 },
} as const;

export type SettingKey = keyof typeof SETTING_DEFINITIONS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTING_DEFINITIONS)[K]['schema']>;
