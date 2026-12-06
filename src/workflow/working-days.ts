/** Which days count as working days; both come from the database (settings, public_holidays). */
export interface WorkCalendar {
  /** ISO weekdays: 1 = Monday … 7 = Sunday. */
  workingWeekdays: readonly number[];
  /** YYYY-MM-DD dates that are not working days. */
  holidays: ReadonlySet<string>;
  /** IANA time zone in which the business's calendar days are counted. */
  timeZone: string;
}

/** The calendar date (YYYY-MM-DD) of an instant in the given time zone. */
export function localDate(instant: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    instant,
  );
}

export function isWorkingDay(isoDate: string, calendar: WorkCalendar): boolean {
  const weekday = new Date(`${isoDate}T00:00:00Z`).getUTCDay() || 7;
  return calendar.workingWeekdays.includes(weekday) && !calendar.holidays.has(isoDate);
}

/** Adds n working days to a YYYY-MM-DD date. */
export function addWorkingDays(isoDate: string, n: number, calendar: WorkCalendar): string {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`working days must be a non-negative integer, got ${n}`);
  if (n > 0 && calendar.workingWeekdays.length === 0) throw new RangeError('the calendar has no working weekdays');
  const d = new Date(`${isoDate}T00:00:00Z`);
  let remaining = n;
  while (remaining > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (isWorkingDay(d.toISOString().slice(0, 10), calendar)) remaining--;
  }
  return d.toISOString().slice(0, 10);
}

/** Last day (inclusive) for work requested at `requestedAt` with the given deadline in working days. */
export function deadlineFor(deadlineWorkingDays: number, requestedAt: Date, calendar: WorkCalendar): string {
  return addWorkingDays(localDate(requestedAt, calendar.timeZone), deadlineWorkingDays, calendar);
}
