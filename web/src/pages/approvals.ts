import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { ConfigRow, FullConfig, Job, Page, Role, Transition } from '../api/types';

/**
 * The job statuses a role may move a job out of, by the configured status rules: for an immo
 * user, the work waiting for their approval (by default "Validated"). Each with the rule that
 * moves it on by itself after some working days, if any.
 */
export function approvalStatuses(transitions: Transition[], statuses: ConfigRow[], role: Role) {
  const mine = transitions.filter((tr) => tr.allowedRoles.includes(role));
  return statuses
    .filter((s) => s.active && mine.some((tr) => tr.fromStatusId === s.id))
    .map((status) => ({ status, auto: mine.find((tr) => tr.fromStatusId === status.id && tr.autoAfterWorkingDays !== null) }));
}

/** The jobs waiting for this user's decision, oldest first (as the API pages by deadline). */
export function useApprovals(role: Role, { enabled = true } = {}) {
  const config = useQuery({ queryKey: ['config'], queryFn: () => api.get<FullConfig>('/config'), staleTime: 10 * 60_000, enabled });
  const waiting = config.data ? approvalStatuses(config.data.jobStatusTransitions ?? [], config.data.lists['job-statuses'] ?? [], role) : [];
  const statusIds = waiting.map((w) => w.status.id);
  const phases = [...new Set(waiting.map((w) => w.status.phase).filter((p): p is string => !!p))].join(',');
  const jobs = useInfiniteQuery({
    queryKey: ['jobs', 'approvals', phases],
    queryFn: ({ pageParam }) => api.get<Page<Job>>('/jobs', { phases, cursor: pageParam, limit: 100 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: enabled && phases !== '',
  });
  const rows = (jobs.data?.pages.flatMap((p) => p.items) ?? []).filter((j) => statusIds.includes(j.statusId));
  return {
    waiting,
    rows,
    jobs,
    error: config.error ?? jobs.error,
    loading: config.isPending || (phases !== '' && jobs.isPending),
  };
}
