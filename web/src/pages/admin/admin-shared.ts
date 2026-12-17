import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { AdminUser, Role } from '../../api/types';
import type { MessageKey } from '../../i18n/messages';

/** Administration sections and who may open them (the API checks again). */
export const ADMIN_SECTIONS: { path: string; key: MessageKey; roles: Role[]; testData?: true }[] = [
  { path: 'users', key: 'admin.users', roles: ['ADMIN', 'IMMO_ADMIN'] },
  { path: 'companies', key: 'admin.companies', roles: ['ADMIN', 'IMMO_ADMIN'] },
  { path: 'schedules', key: 'admin.schedules', roles: ['ADMIN', 'PLANNER'] },
  { path: 'stock', key: 'admin.stock', roles: ['ADMIN', 'PLANNER'] },
  { path: 'fleet', key: 'admin.fleet', roles: ['ADMIN'] },
  { path: 'billboards', key: 'admin.billboards', roles: ['ADMIN'] },
  { path: 'items', key: 'admin.items', roles: ['ADMIN'] },
  { path: 'methods', key: 'admin.methods', roles: ['ADMIN'] },
  { path: 'lists', key: 'admin.lists', roles: ['ADMIN'] },
  { path: 'transitions', key: 'admin.transitions', roles: ['ADMIN'] },
  { path: 'holidays', key: 'admin.holidays', roles: ['ADMIN'] },
  { path: 'pricing', key: 'admin.pricing', roles: ['ADMIN'] },
  { path: 'invoicing', key: 'admin.invoicing', roles: ['ADMIN'] },
  { path: 'settings', key: 'admin.settings', roles: ['ADMIN'] },
  { path: 'nightly', key: 'admin.nightly', roles: ['ADMIN'] },
  // TEMPORARY: only shown while the API has TEST_DATA_ENABLED=true.
  { path: 'test-data', key: 'admin.testData', roles: ['ADMIN'], testData: true },
];

export const adminSectionsFor = (role: Role, { testData = false } = {}) =>
  ADMIN_SECTIONS.filter((s) => s.roles.includes(role) && (!s.testData || testData));

/** TEMPORARY: whether the API offers the test data generator (to admins, when switched on). */
export function useTestDataEnabled(role: Role): boolean {
  const status = useQuery({
    queryKey: ['test-data'],
    queryFn: () => api.get<{ enabled: boolean }>('/test-data'),
    enabled: role === 'ADMIN',
    staleTime: Infinity,
    retry: false,
  });
  return status.data?.enabled === true;
}
export const sectionRoles = (path: string) => ADMIN_SECTIONS.find((s) => s.path === path)!.roles;

export const useInstallers = () =>
  useQuery({ queryKey: ['users', 'installers'], queryFn: () => api.get<AdminUser[]>('/users?role=INSTALLER') });

export const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;
