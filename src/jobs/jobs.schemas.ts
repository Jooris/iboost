import { z } from 'zod';
import { jobPhase } from '../db/schema.js';

export const listJobsSchema = z.strictObject({
  /** Comma-separated phases, e.g. REQUESTED,PLANNED. Default: open work (REQUESTED, PLANNED, IN_PROGRESS). */
  phases: z
    .string()
    .transform((v) => v.split(',').filter(Boolean))
    .pipe(z.array(z.enum(jobPhase.enumValues)).min(1))
    .optional(),
  statusId: z.uuid().optional(),
  /** Comma-separated status ids, combined with OR. Without phases, they replace the default of open work. */
  statusIds: z
    .string()
    .transform((v) => v.split(',').filter(Boolean))
    .pipe(z.array(z.uuid()).min(1).max(100))
    .optional(),
  projectId: z.uuid().optional(),
  assignedInstallerId: z.uuid().optional(),
  /** Deadline on or before this day. */
  deadlineTo: z.iso.date().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  cursor: z.string().max(200).optional(),
});
export type ListJobs = z.infer<typeof listJobsSchema>;

const itemLines = (quantity: z.ZodNumber) =>
  z
    .array(z.strictObject({ itemId: z.uuid(), direction: z.enum(['OUT', 'IN']), quantity: quantity.max(10_000) }))
    .max(100)
    .refine((lines) => new Set(lines.map((l) => `${l.itemId}:${l.direction}`)).size === lines.length, 'One line per item and direction');

export const jobItemsSchema = itemLines(z.number().positive());
export type JobItemsInput = z.infer<typeof jobItemsSchema>;

/** What the installer really used (OUT) and brought back (IN) when finishing; 0 = not used. Materials only. */
export const usedItemsSchema = itemLines(z.number().min(0));
export type UsedItemsInput = z.infer<typeof usedItemsSchema>;

export const changeStatusSchema = z.strictObject({
  toStatusId: z.uuid(),
  comment: z.string().trim().max(2000).optional(),
  /** The status the user saw; refused if someone changed it meanwhile. */
  expectedFromStatusId: z.uuid().optional(),
  /** Only when finishing the work (IN_PROGRESS → WORK_DONE): the complete list of materials used and brought back. */
  usedItems: usedItemsSchema.optional(),
});
export type ChangeStatus = z.infer<typeof changeStatusSchema>;
