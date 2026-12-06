import type { Role } from '../api/types';

export const isImmo = (role: Role) => role === 'IMMO_AGENT' || role === 'IMMO_ADMIN';
export const isOffice = (role: Role) => role === 'PLANNER' || role === 'ADMIN';

/** Where each role starts. */
export const homeFor = (role: Role) => (isImmo(role) ? '/projects' : role === 'INSTALLER' ? '/my-day' : '/planning');
