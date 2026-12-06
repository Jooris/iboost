import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

@Policy()
export class JobsPolicy {
  /** Planning work: who does it, when, with what. */
  plan(user: Actor | null): boolean {
    return user?.role === 'PLANNER' || user?.role === 'ADMIN';
  }
}
