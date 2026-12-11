import type { locale } from '../db/schema.js';
import type { UserRole } from '../workflow/phases.js';

/** The signed-in user a request acts for, as loaded on every request (never from a token). */
export interface Actor {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  /** To be reached by colleagues and customers (call buttons). */
  phone?: string | null;
  role: UserRole;
  locale: (typeof locale.enumValues)[number];
  /** Set for immo company users: they only see their own company's data. */
  immoCompanyId: string | null;
}

export const IMMO_ROLES: readonly UserRole[] = ['IMMO_AGENT', 'IMMO_ADMIN'];
export const STAFF_ROLES: readonly UserRole[] = ['PLANNER', 'INSTALLER', 'ADMIN'];

export const isImmoUser = (actor: Actor): actor is Actor & { immoCompanyId: string } =>
  actor.immoCompanyId !== null;

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: Actor;
    sessionExtra: { user: Actor };
  }
}
