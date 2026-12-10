import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/**
 * Push notifications: every signed-in user manages the devices of their own account (the
 * service scopes it). For now only installers get notifications (their plan changed); the
 * app only offers it to them.
 */
@Policy()
export class PushPolicy {
  manageOwn(user: Actor | null): boolean {
    return user !== null;
  }
}
