import { describe, expect, it } from 'vitest';
import { autoTransitionFrom, isAutoTransitionDue } from './auto-transitions.js';
import type { WorkCalendar } from './working-days.js';

const calendar: WorkCalendar = {
  workingWeekdays: [1, 2, 3, 4, 5],
  holidays: new Set(['2026-12-25']),
  timeZone: 'Europe/Brussels',
};

describe('isAutoTransitionDue', () => {
  // Validated on Monday 7 December 2026, 15:00 in Brussels.
  const validatedAt = new Date('2026-12-07T14:00:00Z');

  it('is not due before 5 working days have passed', () => {
    expect(isAutoTransitionDue(validatedAt, 5, new Date('2026-12-11T22:00:00Z'), calendar)).toBe(false); // Fri
    expect(isAutoTransitionDue(validatedAt, 5, new Date('2026-12-13T12:00:00Z'), calendar)).toBe(false); // Sun
  });

  it('is due from the 5th working day on', () => {
    expect(isAutoTransitionDue(validatedAt, 5, new Date('2026-12-13T23:30:00Z'), calendar)).toBe(true); // Mon 00:30 Brussels
    expect(isAutoTransitionDue(validatedAt, 5, new Date('2026-12-20T12:00:00Z'), calendar)).toBe(true);
  });

  it('does not count holidays', () => {
    const tuesday = new Date('2026-12-22T09:00:00Z');
    // Wed 23, Thu 24, (Fri 25 holiday), Mon 28, Tue 29, Wed 30.
    expect(isAutoTransitionDue(tuesday, 5, new Date('2026-12-29T12:00:00Z'), calendar)).toBe(false);
    expect(isAutoTransitionDue(tuesday, 5, new Date('2026-12-30T12:00:00Z'), calendar)).toBe(true);
  });
});

describe('autoTransitionFrom', () => {
  it('picks the soonest automatic transition out of a status', () => {
    const transitions = [
      { fromStatusId: 'validated', toStatusId: 'approved', autoAfterWorkingDays: 5 },
      { fromStatusId: 'validated', toStatusId: 'escalated', autoAfterWorkingDays: 3 },
      { fromStatusId: 'finished', toStatusId: 'validated', autoAfterWorkingDays: 1 },
    ];
    expect(autoTransitionFrom('validated', transitions)?.toStatusId).toBe('escalated');
    expect(autoTransitionFrom('planned', transitions)).toBeUndefined();
  });
});
