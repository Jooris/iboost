import { localDate } from '../workflow/working-days.js';
import { addDays } from '../planning/zoned-time.js';

/** Scheduled runs start in the first hours after midnight; a server down all night skips that night. */
export const CATCH_UP_UNTIL_HOUR = 6;

/**
 * The day a nightly run at `now` is for: the one that just ended. Null after the catch-up hours,
 * so a server started in the afternoon doesn't publish that day's drafts.
 */
export function nightlyDay(now: Date, timeZone: string): string | null {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour >= CATCH_UP_UNTIL_HOUR) return null;
  return addDays(localDate(now, timeZone), -1);
}

/** The day that ended before today, for a run an admin starts. */
export function previousDay(now: Date, timeZone: string): string {
  return addDays(localDate(now, timeZone), -1);
}
