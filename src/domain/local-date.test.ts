import { describe, expect, test } from 'vitest';
import {
  addDays,
  addMonthsClamped,
  fromDbDate,
  toDbDate,
  compareLocalDate,
  diffDays,
  parseLocalDate,
  seoulMidnightUtc,
  todayInSeoul,
} from './local-date';

describe('local-date', () => {
  test('addMonthsClamped', () => {
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsClamped('2027-01-31', 2)).toBe('2027-03-31');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsClamped('2027-03-15', 6)).toBe('2027-09-15');
    expect(addMonthsClamped('2027-11-15', 3)).toBe('2028-02-15');
  });
  test('diffDays / addDays / compare', () => {
    expect(diffDays('2027-05-15', '2027-05-24')).toBe(9);
    expect(diffDays('2027-05-24', '2027-05-15')).toBe(-9);
    expect(addDays('2027-02-27', 2)).toBe('2027-03-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(compareLocalDate('2027-01-01', '2027-01-02')).toBe(-1);
    expect(compareLocalDate('2027-01-02', '2027-01-02')).toBe(0);
    expect(compareLocalDate('2027-01-03', '2027-01-02')).toBe(1);
  });
  test('Seoul time', () => {
    expect(todayInSeoul(new Date('2027-03-14T15:30:00Z'))).toBe('2027-03-15');
    expect(todayInSeoul(new Date('2027-03-14T14:59:59Z'))).toBe('2027-03-14');
    expect(seoulMidnightUtc('2027-03-15').toISOString()).toBe('2027-03-14T15:00:00.000Z');
  });
  test('parseLocalDate', () => {
    expect(parseLocalDate('2027-02-28')).toBe('2027-02-28');
    expect(() => parseLocalDate('2027-02-30')).toThrow();
    expect(() => parseLocalDate('2027-2-3')).toThrow();
    expect(() => parseLocalDate('garbage')).toThrow();
  });
  test('toDbDate / fromDbDate round-trip at UTC midnight', () => {
    for (const d of ['2027-03-15', '2028-02-29', '2027-12-31']) {
      expect(fromDbDate(toDbDate(d))).toBe(d);
    }
    expect(toDbDate('2027-03-15').toISOString()).toBe('2027-03-15T00:00:00.000Z');
  });
});
