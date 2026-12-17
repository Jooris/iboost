import { z } from 'zod';
import { nightlyJob } from '../db/schema.js';

export const runNightlyJobSchema = z.object({ job: z.enum(nightlyJob.enumValues) });
export type RunNightlyJob = z.infer<typeof runNightlyJobSchema>;
