import type { LocalDate } from './local-date';
import { seoulMidnightUtc } from './local-date';
import type { PriceBreakdown } from './pricing';

export type PayoutLine = {
  dueAt: Date;
  periodStart: LocalDate;
  periodEnd: LocalDate;
  rentKrw: number;
  depositKrw: number;
  commissionKrw: number;
  amountKrw: number;
};

const DAY_MS = 86_400_000;

export function buildPayoutSchedule(input: { breakdown: PriceBreakdown; commissionRate: number }): PayoutLine[] {
  const { breakdown, commissionRate } = input;
  return breakdown.periods.map((period, i) => {
    const first = i === 0;
    const base = seoulMidnightUtc(period.start).getTime();
    const depositKrw = first ? breakdown.depositKrw : 0;
    const commissionKrw = Math.floor(period.rentKrw * commissionRate);
    return {
      dueAt: new Date(first ? base + DAY_MS : base),
      periodStart: period.start,
      periodEnd: period.end,
      rentKrw: period.rentKrw,
      depositKrw,
      commissionKrw,
      amountKrw: period.rentKrw - commissionKrw + depositKrw,
    };
  });
}
