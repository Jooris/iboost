import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/** Who may add or remove photos at all; which jobs, and when, is checked in the service. */
@Policy()
export class PhotosPolicy {
  change(user: Actor | null): boolean {
    return user?.role === 'INSTALLER' || user?.role === 'PLANNER' || user?.role === 'ADMIN';
  }
}
