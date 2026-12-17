import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/** The nightly jobs' log, and running a job now: administrators. */
@Policy()
export class NightlyPolicy {
  manage(user: Actor | null): boolean {
    return user?.role === 'ADMIN';
  }
}
