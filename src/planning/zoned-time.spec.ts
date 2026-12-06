import { describe, expect, it } from 'vitest';
import { addDays, clockOf, datesBetween, isoWeekday, secondsOfDay, zonedInstant } from './zoned-time.js';

describe('zoned time', () => {
  it('converts local working hours to instants, summer and winter', () => {
    expect(zonedInstant('2026-12-07', secondsOfDay('08:00'), 'Europe/Brussels').toISOString()).toBe('2026-12-07T07:00:00.000Z');
    expect(zonedInstant('2026-07-07', secondsOfDay('08:00'), 'Europe/Brussels').toISOString()).toBe('2026-07-07T06:00:00.000Z');
    // The night clocks go forward (29 March 2026, 02:00 → 03:00).
    expect(zonedInstant('2026-03-29', secondsOfDay('08:30:15'), 'Europe/Brussels').toISOString()).toBe('2026-03-29T06:30:15.000Z');
  });

  it('handles clock times and dates', () => {
    expect(clockOf(secondsOfDay('16:30'))).toBe('16:30');
    expect(datesBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(isoWeekday('2026-12-06')).toBe(7);
  });
});
