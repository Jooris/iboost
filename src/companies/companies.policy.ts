import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

@Policy()
export class CompaniesPolicy {
  /** Installers have no business with companies; the service scopes immo users to their own. */
  read(user: Actor | null): boolean {
    return !!user && user.role !== 'INSTALLER';
  }

  create(user: Actor | null): boolean {
    return user?.role === 'ADMIN';
  }

  /** ADMIN, or an immo company's admin for its branding (checked in the service). */
  update(user: Actor | null): boolean {
    return user?.role === 'ADMIN' || user?.role === 'IMMO_ADMIN';
  }
}
