import { Policy } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';

/** Immo users work on their own company's projects (the service scopes them); ImmoBoost office staff on all. */
@Policy()
export class ProjectsPolicy {
  read(user: Actor | null): boolean {
    return !!user && user.role !== 'INSTALLER';
  }

  /** Create projects and request work: the immo companies, or an ImmoBoost admin on their behalf. */
  request(user: Actor | null): boolean {
    return user?.role === 'IMMO_AGENT' || user?.role === 'IMMO_ADMIN' || user?.role === 'ADMIN';
  }

  /** When work may be done at a project: the requester (immo users, for their own company) or the office. */
  restrictPlanning(user: Actor | null): boolean {
    return this.request(user) || user?.role === 'PLANNER';
  }
}
