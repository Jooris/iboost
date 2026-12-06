import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

/** Validates a value against a schema chosen at run time (when @Body({ schema }) can't name it). */
export function validate<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      message: result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`),
    });
  }
  return result.data;
}
