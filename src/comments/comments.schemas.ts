import { z } from 'zod';

export const commentSchema = z.strictObject({
  body: z.string().trim().min(1).max(4000),
  /** On a project: about this job of it. */
  jobId: z.uuid().nullable().optional(),
});
export type CommentInput = z.infer<typeof commentSchema>;
