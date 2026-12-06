import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/** Configuration: everyone signed in reads it (the app needs it); only ADMIN changes it. */
@Policy()
export class ConfigPolicy {
  read(user: Actor | null): boolean {
    return user !== null;
  }

  manage(user: Actor | null): boolean {
    return user?.role === 'ADMIN';
  }
}
