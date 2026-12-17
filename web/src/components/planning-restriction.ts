import type { PlanningRestrictionRule } from '../api/types';
import { useI18n } from '../i18n/i18n-context';

/** Where the morning ends and the afternoon starts. */
export const NOON = '12:00';
export const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
export const WORKING_DAYS = [1, 2, 3, 4, 5];

/** The basic choices for the hours of a rule; HOURS is any other from/to. */
export type DayPart = 'DAY' | 'MORNING' | 'AFTERNOON' | 'HOURS';

export function partOf(rule: PlanningRestrictionRule): DayPart {
  if (!rule.from && !rule.to) return 'DAY';
  if (!rule.from && rule.to === NOON) return 'MORNING';
  if (rule.from === NOON && !rule.to) return 'AFTERNOON';
  return 'HOURS';
}

export function withPart(rule: PlanningRestrictionRule, part: DayPart): PlanningRestrictionRule {
  switch (part) {
    case 'DAY':
      return { ...rule, from: null, to: null };
    case 'MORNING':
      return { ...rule, from: null, to: NOON };
    case 'AFTERNOON':
      return { ...rule, from: NOON, to: null };
    case 'HOURS':
      return { ...rule, from: rule.from ?? '09:00', to: rule.to ?? '17:00' };
  }
}

/** Rules the API accepts: each with a day, and hours in the right order. */
export const restrictionValid = (rules: PlanningRestrictionRule[]) => rules.every((r) => r.weekdays.length > 0 && (!r.from || !r.to || r.from < r.to));

/** Runs of consecutive weekdays: [1,2,3,5] → [[1,3],[5,5]]. */
function runs(days: number[]): [number, number][] {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (const d of sorted) {
    const last = out.at(-1);
    if (last && last[1] === d - 1) last[1] = d;
    else out.push([d, d]);
  }
  return out;
}

/** A restriction in a few words, e.g. "Mon–Fri mornings; Sat 09:00–11:00"; null when there is none. */
export function useDescribeRestriction() {
  const { t, date } = useI18n();
  // 2024-01-01 was a Monday.
  const dayName = (d: number) => date(`2024-01-0${d}`, { weekday: 'short' });
  const days = (weekdays: number[]) => {
    const set = [...new Set(weekdays)].sort((a, b) => a - b);
    if (set.length === 7) return t('restriction.everyDay');
    if (set.join() === WORKING_DAYS.join()) return t('restriction.workingDays');
    return runs(set)
      .map(([a, b]) => (a === b ? dayName(a) : b === a + 1 ? `${dayName(a)}, ${dayName(b)}` : `${dayName(a)}–${dayName(b)}`))
      .join(', ');
  };
  const hours = (r: PlanningRestrictionRule) => {
    switch (partOf(r)) {
      case 'DAY':
        return '';
      case 'MORNING':
        return t('restriction.mornings');
      case 'AFTERNOON':
        return t('restriction.afternoons');
      default:
        if (r.from && r.to) return `${r.from}–${r.to}`;
        return r.from ? t('restriction.fromOnly', { from: r.from }) : t('restriction.toOnly', { to: r.to ?? '' });
    }
  };
  return (rules: PlanningRestrictionRule[] | null | undefined): string | null =>
    rules?.length ? rules.map((r) => [days(r.weekdays), hours(r)].filter(Boolean).join(' ')).join('; ') : null;
}
