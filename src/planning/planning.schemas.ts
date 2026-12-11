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

const moveTarget = {
  toInstallerId: z.uuid(),
  toDate: isoDate,
  /** 0-based place among the job stops of the target plan (without the stop being moved). */
  position: z.int().min(0),
  /** Save even when there are warnings. */
  force: z.boolean().optional(),
};

/** A stop already in a plan, or open jobs (one project) planned by hand. */
export const planningMoveSchema = z.union([
  z.strictObject({ routeStopId: z.uuid(), ...moveTarget }),
  z.strictObject({ jobIds: z.array(z.uuid()).min(1).max(50), ...moveTarget }),
]);
export type PlanningMove = z.infer<typeof planningMoveSchema>;

export const unplanStopSchema = z.strictObject({
  force: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type UnplanStop = z.infer<typeof unplanStopSchema>;

const ownDayTarget = {
  /** 0-based place among the day's visits; left out for work taken in: where it fits best. */
  position: z.int().min(0).optional(),
  force: z.boolean().optional(),
};

/** A change to one's own day: a visit to another place in it, or open work (one project) taken into it. */
export const ownDayMoveSchema = z.union([
  z.strictObject({ routeStopId: z.uuid(), ...ownDayTarget, position: z.int().min(0) }),
  z.strictObject({ jobIds: z.array(z.uuid()).min(1).max(50), ...ownDayTarget }),
]);
export type OwnDayMove = z.infer<typeof ownDayMoveSchema>;

export const addBreakSchema = z.strictObject({
  /** The visit the break comes after; null or left out: at the start of the day. */
  afterStopId: z.uuid().nullable().optional(),
  minutes: z.int().min(5).max(240),
});
export type AddBreak = z.infer<typeof addBreakSchema>;

export const closeDaySchema = z.strictObject({
  /** Why work stayed open; kept with each job's history and shown to the planner. */
  note: z.string().trim().max(1000).nullable().optional(),
});
export type CloseDay = z.infer<typeof closeDaySchema>;

export const listPlanningChangesSchema = z.strictObject({
  /** Also the ones already reviewed (the last 100). */
  all: z.stringbool().optional(),
});
export type ListPlanningChanges = z.infer<typeof listPlanningChangesSchema>;
