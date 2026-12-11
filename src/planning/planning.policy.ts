import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

const office = (user: Actor | null) => user?.role === 'ADMIN' || user?.role === 'PLANNER';

/** Planning is ImmoBoost's. Installers see their own published plans and schedule (scoped in the services). */
@Policy()
export class PlanningPolicy {
  plan(user: Actor | null): boolean {
    return office(user);
  }

  read(user: Actor | null): boolean {
    return office(user) || user?.role === 'INSTALLER';
  }

  /** Changing one's own working day (the service checks it is their plan); the office may too. */
  ownDay(user: Actor | null): boolean {
    return office(user) || user?.role === 'INSTALLER';
  }

  /** Confirming a plan was seen is the installer's own (the service checks it is their plan). */
  confirmSeen(user: Actor | null): boolean {
    return user?.role === 'INSTALLER';
  }
}
