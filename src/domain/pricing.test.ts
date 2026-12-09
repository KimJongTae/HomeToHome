import { describe, expect, test } from 'vitest';
import { calculateStay, StayRuleError } from './pricing';

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(StayRuleError);
    return (e as StayRuleError).code;
  }
  return undefined;
}

describe('calculateStay', () => {
  test('spec example: 3/15 → 5/24 at 600,000', () => {
    const r = calculateStay({ checkIn: '2027-03-15', checkOut: '2027-05-24', monthlyRentKrw: 600_000, depositKrw: 1_000_000 });
    expect(r).toMatchObject({ months: 2, extraNights: 9, rentKrw: 1_380_000, depositKrw: 1_000_000, totalKrw: 2_380_000 });
    expect(r.periods.map(p => [p.start, p.end, p.kind, p.rentKrw])).toEqual([
      ['2027-03-15', '2027-04-15', 'MONTH', 600_000],
      ['2027-04-15', '2027-05-15', 'MONTH', 600_000],
      ['2027-05-15', '2027-05-24', 'NIGHTS', 180_000],
    ]);
  });
  test('exactly one month from 1/31 ends 2/28', () => {
    expect(calculateStay({ checkIn: '2027-01-31', checkOut: '2027-02-28', monthlyRentKrw: 500_000, depositKrw: 0 }))
      .toMatchObject({ months: 1, extraNights: 0, rentKrw: 500_000 });
  });
  test('multi-month month-end: 1/31 → 4/10', () => {
    const r = calculateStay({ checkIn: '2027-01-31', checkOut: '2027-04-10', monthlyRentKrw: 600_000, depositKrw: 0 });
    expect(r).toMatchObject({ months: 2, extraNights: 10 });
    expect(r.periods.map(p => [p.start, p.end, p.kind, p.rentKrw])).toEqual([
      ['2027-01-31', '2027-02-28', 'MONTH', 600_000],
      ['2027-02-28', '2027-03-31', 'MONTH', 600_000],
      ['2027-03-31', '2027-04-10', 'NIGHTS', 200_000],
    ]);
  });
  test('nightly amount floors once over the total', () => {
    expect(calculateStay({ checkIn: '2027-03-01', checkOut: '2027-04-08', monthlyRentKrw: 550_000, depositKrw: 0 }).rentKrw)
      .toBe(550_000 + 128_333);
  });
  test('min and max stay', () => {
    const base = { monthlyRentKrw: 1, depositKrw: 0 };
    expect(codeOf(() => calculateStay({ ...base, checkIn: '2027-03-15', checkOut: '2027-04-14' }))).toBe('STAY_TOO_SHORT');
    expect(calculateStay({ ...base, checkIn: '2027-03-15', checkOut: '2027-09-15' }).months).toBe(6);
    expect(codeOf(() => calculateStay({ ...base, checkIn: '2027-03-15', checkOut: '2027-09-16' }))).toBe('STAY_TOO_LONG');
    expect(codeOf(() => calculateStay({ ...base, checkIn: '2027-03-15', checkOut: '2027-03-15' }))).toBe('INVALID_RANGE');
    expect(codeOf(() => calculateStay({ ...base, checkIn: '2027-03-15', checkOut: '2027-03-10' }))).toBe('INVALID_RANGE');
  });
});
