import { isoWeekday, secondsOfDay } from '../zoned-time.js';
import type { PlanningRestrictionRule } from '../../db/schema.js';
import type { TimeWindow } from './types.js';

export type { PlanningRestrictionRule };

/** A rule as the solver uses it: seconds after local midnight. */
export interface RestrictionWindow {
  weekdays: number[];
  start: number;
  end: number;
}

const DAY_SECONDS = 86_400;

/** The solver's form of a restriction; undefined when there is none (any day, any time). */
export function restrictionWindows(rules: readonly PlanningRestrictionRule[] | null | undefined): RestrictionWindow[] | undefined {
  if (!rules || rules.length === 0) return undefined;
  return rules.map((r) => ({
    weekdays: [...r.weekdays],
    start: r.from ? secondsOfDay(r.from) : 0,
    end: r.to ? secondsOfDay(r.to) : DAY_SECONDS,
  }));
}

/** The windows in which work may be done on a date, earliest first. Empty: not that day. */
export function windowsOn(restriction: readonly RestrictionWindow[], date: string): TimeWindow[] {
  const weekday = isoWeekday(date);
  return restriction
    .filter((r) => r.weekdays.includes(weekday))
    .map(({ start, end }) => ({ start, end }))
    .sort((a, b) => a.start - b.start);
}

/** Whether the restriction lets work be done on that date at all. */
export function allowsDate(restriction: readonly RestrictionWindow[] | undefined, date: string): boolean {
  return !restriction || windowsOn(restriction, date).length > 0;
}

/**
 * The earliest time from `arrival` on at which a visit of `seconds` fits wholly in one of the
 * windows of the date (waiting for a window to open if need be); null when none is left.
 */
export function earliestStart(restriction: readonly RestrictionWindow[], date: string, arrival: number, seconds: number): number | null {
  for (const w of windowsOn(restriction, date)) {
    const start = Math.max(arrival, w.start);
    if (start + seconds <= w.end) return start;
  }
  return null;
}
