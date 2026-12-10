import { useCallback, useState } from 'react';
import type { Absence, ScheduleRow } from '../api/types';

/** An installer in the planner: a row (week) or a column (day), with or without plans. */
export interface InstallerRow {
  id: string;
  name: string;
  plate: string | null;
  /** In the list of active installers; false for one that only shows up through a plan (an inactive installer, say). */
  listed: boolean;
}

/** Why an installer without a plan has nothing that day. */
export type Availability = 'absent' | 'off' | 'free';

/**
 * Absent (a day off), not working (no hours in the weekly schedule that weekday; an empty schedule means
 * the working weekdays) or free. Free while the schedule is not known yet.
 */
export function availability(date: string, schedule: ScheduleRow[] | undefined, absences: Absence[] | undefined): Availability {
  if (absences?.some((a) => a.startDate <= date && date <= a.endDate)) return 'absent';
  if (!schedule) return 'free';
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
  const works = schedule.length ? schedule.some((r) => r.weekday === weekday) : weekday <= 5;
  return works ? 'free' : 'off';
}

export const HIDDEN_INSTALLERS_KEY = 'planner.hiddenInstallers';

/**
 * The installers the planner hides, kept in localStorage. Hidden ones are stored, not chosen ones,
 * so an installer added later is shown until someone hides them.
 */
export function useHiddenInstallers(): [Set<string>, (hidden: Set<string>) => void] {
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(HIDDEN_INSTALLERS_KEY) ?? '[]');
      return new Set(Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);
    } catch {
      return new Set();
    }
  });
  const update = useCallback((next: Set<string>) => {
    setHidden(next);
    try {
      if (next.size) localStorage.setItem(HIDDEN_INSTALLERS_KEY, JSON.stringify([...next]));
      else localStorage.removeItem(HIDDEN_INSTALLERS_KEY);
    } catch {
      // Storage full or blocked: the choice still holds until the page is reloaded.
    }
  }, []);
  return [hidden, update];
}
