import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/** Everyone signed in may look up addresses. */
@Policy()
export class GeocodingPolicy {
  search(user: Actor | null): boolean {
    return user !== null;
  }
}
