import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/**
 * Comments are ImmoBoost's internal conversation: the office on every project and job, an
 * installer on the jobs assigned to them (checked in the service). Never the immo companies.
 */
@Policy()
export class CommentsPolicy {
  /** A job's comments and log. */
  job(user: Actor | null): boolean {
    return user?.role === 'ADMIN' || user?.role === 'PLANNER' || user?.role === 'INSTALLER';
  }

  /** A project's comments and the full log of all its jobs. */
  project(user: Actor | null): boolean {
    return user?.role === 'ADMIN' || user?.role === 'PLANNER';
  }
}
