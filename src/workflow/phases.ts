import type { advertisementPhase, jobEffect, jobPhase, projectPhase, userRole } from '../db/schema.js';

// The behaviours the engine implements. Statuses and types are data (see src/db/schema.ts);
// each points to one of these.

export type JobPhase = (typeof jobPhase.enumValues)[number];
export type JobEffect = (typeof jobEffect.enumValues)[number];
export type ProjectPhase = (typeof projectPhase.enumValues)[number];
export type AdvertisementPhase = (typeof advertisementPhase.enumValues)[number];
export type UserRole = (typeof userRole.enumValues)[number];

/** Work still to be done on site. */
export function isOpenPhase(phase: JobPhase): boolean {
  return phase === 'REQUESTED' || phase === 'PLANNED' || phase === 'IN_PROGRESS';
}

/** Open and nobody on site yet: the engine may cancel it. */
export function isCancellablePhase(phase: JobPhase): boolean {
  return phase === 'REQUESTED' || phase === 'PLANNED';
}
