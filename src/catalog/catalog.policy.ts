import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/** Everyone signed in reads the catalog (immo users a filtered view); only ADMIN changes it. */
@Policy()
export class CatalogPolicy {
  read(user: Actor | null): boolean {
    return user !== null;
  }

  manage(user: Actor | null): boolean {
    return user?.role === 'ADMIN';
  }
}
