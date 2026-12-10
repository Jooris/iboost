import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

@Policy()
export class TestDataPolicy {
  generate(user: Actor | null): boolean {
    return user?.role === 'ADMIN';
  }
}
