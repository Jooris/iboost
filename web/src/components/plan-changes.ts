import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { DayPlan, DayPlanChangeNotice } from '../api/types';
import { addDays, today } from '../dates';
import { formatAddress } from '../format';
import type { I18n } from '../i18n/i18n-context';

/**
 * How the installer's screens keep their plan fresh: again when the app comes back into view,
 * and every few minutes while it is open, so a change by the planner shows without a reload.
 */
export const KEEP_FRESH = { refetchInterval: 2 * 60_000, refetchOnWindowFocus: true } as const;

/** How far ahead the menu looks for changed plans. */
const LOOK_AHEAD_DAYS = 30;

/** The installer's published plans from today on that changed since they last looked. */
export function useUnseenPlans(enabled: boolean) {
  const from = today();
  const plans = useQuery({
    queryKey: ['day-plans', 'mine', 'unseen', from],
    queryFn: () => api.get<DayPlan[]>('/day-plans', { from, to: addDays(from, LOOK_AHEAD_DAYS) }),
    enabled,
    ...KEEP_FRESH,
  });
  return (plans.data ?? []).filter(hasUnseenChanges);
}

export const hasUnseenChanges = (plan: DayPlan) => plan.status !== 'DRAFT' && (plan.unseenChanges?.length ?? 0) > 0;

/** One line about a change, for the installer: "Nieuw: Kerkstraat 12, 9000 Gent om 10:30". */
export function changeLine({ t, time }: Pick<I18n, 't' | 'time'>, change: DayPlanChangeNotice): string {
  const address = change.project ? formatAddress(change.project) : '';
  if (change.kind === 'STOP_ADDED') return t('myDay.change.added', { address, time: change.plannedArrival ? time(change.plannedArrival) : '' });
  if (change.kind === 'STOP_REMOVED') return t('myDay.change.removed', { address });
  const was = change.previousArrival ? time(change.previousArrival) : '';
  const now = change.plannedArrival ? time(change.plannedArrival) : '';
  return was !== now ? t('myDay.change.time', { address, time: now, was }) : t('myDay.change.order', { address });
}
