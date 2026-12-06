import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/** Stock and fleet are ImmoBoost's: immo companies have no access. */
@Policy()
export class StockPolicy {
  read(user: Actor | null): boolean {
    return user?.role === 'ADMIN' || user?.role === 'PLANNER' || user?.role === 'INSTALLER';
  }

  /** Installers too, but only loading and unloading their own van (checked in the service). */
  move(user: Actor | null): boolean {
    return this.read(user);
  }

  count(user: Actor | null): boolean {
    return user?.role === 'ADMIN' || user?.role === 'PLANNER';
  }

  manageFleet(user: Actor | null): boolean {
    return user?.role === 'ADMIN';
  }
}
