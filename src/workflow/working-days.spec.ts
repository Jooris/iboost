import { describe, expect, it } from 'vitest';
import { addWorkingDays, deadlineFor, localDate, type WorkCalendar } from './working-days.js';

const calendar = (over: Partial<WorkCalendar> = {}): WorkCalendar => ({
  workingWeekdays: [1, 2, 3, 4, 5],
  holidays: new Set(),
  timeZone: 'Europe/Brussels',
  ...over,
});

describe('addWorkingDays', () => {
  it('skips non-working weekdays', () => {
    expect(addWorkingDays('2026-12-04', 1, calendar())).toBe('2026-12-07'); // Fri + 1 = Mon
    expect(addWorkingDays('2026-12-07', 5, calendar())).toBe('2026-12-14');
    expect(addWorkingDays('2026-12-05', 1, calendar())).toBe('2026-12-07'); // Sat + 1 = Mon
  });

  it('skips public holidays', () => {
    const c = calendar({ holidays: new Set(['2026-12-25', '2027-01-01']) });
    expect(addWorkingDays('2026-12-24', 1, c)).toBe('2026-12-28');
    expect(addWorkingDays('2026-12-31', 1, c)).toBe('2027-01-04');
  });

  it('follows the configured working weekdays', () => {
    const sixDays = calendar({ workingWeekdays: [1, 2, 3, 4, 5, 6] });
    expect(addWorkingDays('2026-12-04', 1, sixDays)).toBe('2026-12-05'); // Fri + 1 = Sat
  });

  it('returns the same day for zero', () => {
    expect(addWorkingDays('2026-12-05', 0, calendar())).toBe('2026-12-05');
  });

  it('rejects bad input', () => {
    expect(() => addWorkingDays('2026-12-05', -1, calendar())).toThrow(RangeError);
    expect(() => addWorkingDays('2026-12-05', 1.5, calendar())).toThrow(RangeError);
    expect(() => addWorkingDays('2026-12-05', 1, calendar({ workingWeekdays: [] }))).toThrow(RangeError);
  });
});

describe('deadlineFor', () => {
  it('counts from the calendar day in the configured time zone', () => {
    // 23:30 UTC on Sunday is already Monday in Brussels.
    const requestedAt = new Date('2026-12-06T23:30:00Z');
    expect(localDate(requestedAt, 'Europe/Brussels')).toBe('2026-12-07');
    expect(deadlineFor(1, requestedAt, calendar())).toBe('2026-12-08');
    expect(deadlineFor(1, requestedAt, calendar({ timeZone: 'UTC' }))).toBe('2026-12-07');
  });
});
