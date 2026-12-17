import { describe, expect, it } from 'vitest';
import { nightlyDay, previousDay } from './nightly-time.js';

describe('nightlyDay', () => {
  const tz = 'Europe/Brussels';

  it('is the day that just ended, right after midnight local time', () => {
    // 00:05 in Brussels (winter, UTC+1) on 18 December.
    expect(nightlyDay(new Date('2026-12-17T23:05:00Z'), tz)).toBe('2026-12-17');
    // Still caught up at 05:59, e.g. after a restart.
    expect(nightlyDay(new Date('2026-12-18T04:59:00Z'), tz)).toBe('2026-12-17');
  });

  it('does not start a scheduled run later in the day', () => {
    expect(nightlyDay(new Date('2026-12-18T05:00:00Z'), tz)).toBeNull();
    expect(nightlyDay(new Date('2026-12-17T22:59:00Z'), tz)).toBeNull();
  });

  it('follows summer time', () => {
    // 00:30 in Brussels (UTC+2) on 1 July.
    expect(nightlyDay(new Date('2026-06-30T22:30:00Z'), tz)).toBe('2026-06-30');
  });

  it('gives the day before today for a run started by hand', () => {
    expect(previousDay(new Date('2026-12-17T15:00:00Z'), tz)).toBe('2026-12-16');
  });
});
