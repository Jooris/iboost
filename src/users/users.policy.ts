import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

@Policy()
export class UsersPolicy {
  /** Staff who plan or administer, and immo users (to pick colleagues); the service scopes them. */
  read(user: Actor | null): boolean {
    return !!user && user.role !== 'INSTALLER';
  }

  /** ADMIN for everyone, an immo company admin for their company (the service checks). */
  manage(user: Actor | null): boolean {
    return user?.role === 'ADMIN' || user?.role === 'IMMO_ADMIN';
  }
}
