import { z } from 'zod';

export const generateTestDataSchema = z.strictObject({
  /** How many projects to create. */
  projects: z.int().min(1).max(50),
  /** Only for this immo company; otherwise a random one per project. */
  immoCompanyId: z.uuid().optional(),
});
export type GenerateTestData = z.infer<typeof generateTestDataSchema>;
