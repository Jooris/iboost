import { z } from 'zod';
import { clockTime } from '../settings/setting-definitions.js';

const isoDate = z.iso.date();

export const workScheduleSchema = z
  .array(z.strictObject({ weekday: z.int().min(1).max(7), startTime: clockTime, endTime: clockTime }))
  .max(28)
  .superRefine((rows, ctx) => {
    for (const [i, r] of rows.entries()) {
      if (r.startTime >= r.endTime) ctx.addIssue({ code: 'custom', path: [i, 'endTime'], message: 'Must be after the start' });
      const overlap = rows.some((o, j) => j !== i && o.weekday === r.weekday && o.startTime < r.endTime && r.startTime < o.endTime);
      if (overlap) ctx.addIssue({ code: 'custom', path: [i], message: 'Overlaps another period on the same day' });
    }
  });
export type WorkScheduleInput = z.infer<typeof workScheduleSchema>;

export const absenceSchema = z
  .strictObject({ startDate: isoDate, endDate: isoDate, reason: z.string().trim().max(200).nullable().optional() })
  .refine((a) => a.startDate <= a.endDate, { path: ['endDate'], message: 'Must not be before the start' });
export type AbsenceInput = z.infer<typeof absenceSchema>;

export const listAbsencesSchema = z.strictObject({ from: isoDate.optional() });

const MAX_DAYS = 31;
const withinRange = (r: { from: string; to: string }) =>
  r.from <= r.to && (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 < MAX_DAYS;

export const planningRunSchema = z
  .strictObject({
    from: isoDate,
    to: isoDate,
    /** Default: every installer with a van. */
    installerIds: z.array(z.uuid()).min(1).optional(),
  })
  .refine(withinRange, { path: ['to'], message: `At most ${MAX_DAYS} days, not before the start` });
export type PlanningRun = z.infer<typeof planningRunSchema>;

export const listDayPlansSchema = z
  .strictObject({
    from: isoDate,
    to: isoDate,
    installerId: z.uuid().optional(),
    status: z.enum(['DRAFT', 'PUBLISHED', 'IN_PROGRESS', 'DONE']).optional(),
  })
  .refine(withinRange, { path: ['to'], message: `At most ${MAX_DAYS} days, not before the start` });
export type ListDayPlans = z.infer<typeof listDayPlansSchema>;
