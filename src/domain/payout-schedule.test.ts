import { describe, expect, it } from 'vitest';
import { calculateStay } from './pricing';
import { buildPayoutSchedule } from './payout-schedule';

describe('buildPayoutSchedule', () => {
  it('builds one line per period for the spec example', () => {
    const breakdown = calculateStay({
      checkIn: '2027-03-15',
      checkOut: '2027-05-24',
      monthlyRentKrw: 600_000,
      depositKrw: 1_000_000,
    });
    const lines = buildPayoutSchedule({ breakdown, commissionRate: 0.1 });
    expect(lines).toHaveLength(3);
    expect(lines.map((l) => l.amountKrw)).toEqual([540_000 + 1_000_000, 540_000, 162_000]);
    expect(lines[0]!.dueAt.toISOString()).toBe('2027-03-15T15:00:00.000Z');
    expect(lines[1]!.dueAt.toISOString()).toBe('2027-04-14T15:00:00.000Z');
    expect(lines[2]!.dueAt.toISOString()).toBe('2027-05-14T15:00:00.000Z');
    expect(lines.map((l) => l.depositKrw)).toEqual([1_000_000, 0, 0]);
    expect(lines[0]!.periodStart).toBe('2027-03-15');
    expect(lines[0]!.periodEnd).toBe('2027-04-15');
  });

  it('ledger sums back to the total', () => {
    const breakdown = calculateStay({
      checkIn: '2027-03-01',
      checkOut: '2027-07-20',
      monthlyRentKrw: 557_777,
      depositKrw: 333_333,
    });
    const lines = buildPayoutSchedule({ breakdown, commissionRate: 0.13 });
    const sum = lines.reduce((s, l) => s + l.amountKrw + l.commissionKrw, 0);
    expect(sum).toBe(breakdown.totalKrw);
  });

  it('zero commission rate yields zero commission', () => {
    const breakdown = calculateStay({
      checkIn: '2027-03-15',
      checkOut: '2027-05-24',
      monthlyRentKrw: 600_000,
      depositKrw: 1_000_000,
    });
    const lines = buildPayoutSchedule({ breakdown, commissionRate: 0 });
    expect(lines.every((l) => l.commissionKrw === 0)).toBe(true);
  });
});
