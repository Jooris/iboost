import { describe, expect, it } from 'vitest';

// vite.config.ts sets TZ, so the tests run in Belgian time on every platform,
// Windows included.
describe('test timezone', () => {
  it('is Europe/Brussels', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Europe/Brussels');
    // Winter time (CET) is UTC+1, summer time (CEST) is UTC+2.
    expect(new Date('2026-01-15T12:00:00Z').getTimezoneOffset()).toBe(-60);
    expect(new Date('2026-07-15T12:00:00Z').getTimezoneOffset()).toBe(-120);
  });
});
