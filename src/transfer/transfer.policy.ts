import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/** Staff who maintain admin screens; the service checks each screen's own roles. */
@Policy()
export class TransferPolicy {
  use(user: Actor | null): boolean {
    return user?.role === 'ADMIN' || user?.role === 'PLANNER';
  }
}
