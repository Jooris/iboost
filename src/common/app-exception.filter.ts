import { ArgumentsHost, BadRequestException, Catch, ConflictException, HttpException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { WorkflowError } from '../workflow/workflow-error.js';

interface PgError {
  code?: string;
  detail?: string;
  constraint?: string;
  cause?: unknown;
}

/** The PostgreSQL error inside a (Drizzle-wrapped) error, if any. */
export function pgErrorOf(error: unknown): PgError | undefined {
  for (let e = error as PgError | undefined; e; e = e.cause as PgError | undefined) {
    if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return e;
  }
  return undefined;
}

/**
 * Maps domain and database errors to HTTP answers; everything else as Nest does by default.
 * - WorkflowError (state or configuration refuses the request): 409
 * - unique violation: 409; still referenced: 409; unknown reference: 400; check violation: 400
 */
@Catch()
export class AppExceptionFilter extends BaseExceptionFilter {
  override catch(error: unknown, host: ArgumentsHost): void {
    super.catch(this.translate(error), host);
  }

  private translate(error: unknown): unknown {
    if (error instanceof HttpException) return error;
    if (error instanceof WorkflowError) return new ConflictException(error.message);
    const pg = pgErrorOf(error);
    switch (pg?.code) {
      case '23505':
        return new ConflictException('This already exists');
      case '23503':
        return pg.detail?.includes('is still referenced')
          ? new ConflictException('This is in use; deactivate it instead')
          : new BadRequestException('Refers to something that does not exist');
      case '23514':
        return new BadRequestException(`Invalid value (${pg.constraint ?? 'check'})`);
      default:
        return error;
    }
  }
}
