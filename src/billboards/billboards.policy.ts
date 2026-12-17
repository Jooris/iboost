import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/**
 * Admins manage billboards; the planner sees the overview. Everyone signed in may ask which
 * billboards suit a new advertisement and see a picture (immo users only their company's: checked
 * in the service).
 */
@Policy()
export class BillboardsPolicy {
  read(user: Actor | null): boolean {
    return user?.role === 'ADMIN' || user?.role === 'PLANNER';
  }

  manage(user: Actor | null): boolean {
    return user?.role === 'ADMIN';
  }

  use(user: Actor | null): boolean {
    return user !== null;
  }

  /** The billboards of a day plan: its installer and the office (which plans, checked in the service). */
  dayPlan(user: Actor | null): boolean {
    return user?.role === 'ADMIN' || user?.role === 'PLANNER' || user?.role === 'INSTALLER';
  }
}
