import { describe, expect, it } from 'vitest';
import {
  calendarNavigationDelta,
  calendarPeriodLabel,
  localCalendarDate,
  mondayOfCalendarDate,
  shiftCalendarDate,
} from './date';

describe('shiftCalendarDate', () => {
  it('shifts across month, year, and leap-day boundaries', () => {
    expect(shiftCalendarDate('2026-07-31', 1)).toBe('2026-08-01');
    expect(shiftCalendarDate('2026-01-01', -1)).toBe('2025-12-31');
    expect(shiftCalendarDate('2028-02-28', 1)).toBe('2028-02-29');
    expect(shiftCalendarDate('2028-02-29', 1)).toBe('2028-03-01');
  });

  it('rejects malformed or impossible dates and non-integer shifts', () => {
    for (const date of [
      '2026-7-01',
      '2026-02-30',
      '0000-01-01',
      'not-a-date',
    ]) {
      expect(() => shiftCalendarDate(date, 1)).toThrow('Invalid calendar date');
    }

    expect(() => shiftCalendarDate('2026-07-01', 0.5)).toThrow(
      'Invalid day delta',
    );
  });

  it('rejects shifts that overflow the supported calendar-date range', () => {
    expect(() =>
      shiftCalendarDate('2026-01-01', Number.MAX_SAFE_INTEGER),
    ).toThrow('Invalid calendar date');
  });
});

describe('calendar boundaries', () => {
  it('finds the Monday for dates at both ends of a week', () => {
    expect(mondayOfCalendarDate('2026-07-13')).toBe('2026-07-13');
    expect(mondayOfCalendarDate('2026-07-19')).toBe('2026-07-13');
  });

  it('derives Today from local components and rejects invalid clocks', () => {
    expect(localCalendarDate(new Date(2026, 6, 19, 12).getTime())).toBe(
      '2026-07-19',
    );
    expect(() => localCalendarDate(Number.NaN)).toThrow('Invalid clock value');
  });

  it.each([999, 10_000])(
    'rejects a local year outside the supported range: %i',
    (year) => {
      const epochMs = new Date(year, 0, 1, 12).getTime();
      expect(() => localCalendarDate(epochMs)).toThrow('Invalid clock value');
    },
  );

  it('uses one-day and seven-day navigation deltas', () => {
    expect(calendarNavigationDelta('day', -1)).toBe(-1);
    expect(calendarNavigationDelta('day', 1)).toBe(1);
    expect(calendarNavigationDelta('week', -1)).toBe(-7);
    expect(calendarNavigationDelta('week', 1)).toBe(7);
  });

  it('formats exact day and Monday-Sunday week labels', () => {
    expect(calendarPeriodLabel('2026-07-18', 'day')).toBe(
      'Sat, Jul 18, 2026',
    );
    expect(calendarPeriodLabel('2026-07-18', 'week')).toBe(
      'Jul 13, 2026 – Jul 19, 2026',
    );
  });
});
