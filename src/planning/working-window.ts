import type { TimeWindow } from './solver/types.js';
import { isoWeekday, secondsOfDay } from './zoned-time.js';

export interface WeeklyPeriod {
  weekday: number;
  startTime: string;
  endTime: string;
}

/**
 * An installer's working hours on a date from their weekly schedule: from the first period's
 * start to the last one's end. Without an own schedule, the default hours on working weekdays.
 * Undefined when they don't work that weekday. Absences and holidays are not looked at here.
 */
export function workingWindow(
  schedule: readonly WeeklyPeriod[],
  date: string,
  defaults: { workingWeekdays: readonly number[]; dayStart: string; dayEnd: string },
): TimeWindow | undefined {
  const weekday = isoWeekday(date);
  if (schedule.length === 0) {
    return defaults.workingWeekdays.includes(weekday) ? { start: secondsOfDay(defaults.dayStart), end: secondsOfDay(defaults.dayEnd) } : undefined;
  }
  const periods = schedule.filter((s) => s.weekday === weekday);
  if (periods.length === 0) return undefined;
  return { start: Math.min(...periods.map((p) => secondsOfDay(p.startTime))), end: Math.max(...periods.map((p) => secondsOfDay(p.endTime))) };
}
