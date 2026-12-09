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
  payoutKrw: number;
};

const DAY_MS = 86_400_000;

/** commissionRateBps: integer basis points (1000 = 10%), i.e. DB Decimal(5,4) x 10000. */
export function buildPayoutSchedule(input: { breakdown: PriceBreakdown; commissionRateBps: number }): PayoutLine[] {
  const { breakdown, commissionRateBps } = input;
  if (!Number.isInteger(commissionRateBps) || commissionRateBps < 0 || commissionRateBps > 10_000) {
    throw new Error(`Invalid commissionRateBps: ${commissionRateBps}`);
  }
  return breakdown.periods.map((period, i) => {
    const first = i === 0;
    const base = seoulMidnightUtc(period.start).getTime();
    const depositKrw = first ? breakdown.depositKrw : 0;
    const commissionKrw = Math.floor((period.rentKrw * commissionRateBps) / 10_000);
    return {
      dueAt: new Date(first ? base + DAY_MS : base),
      periodStart: period.start,
      periodEnd: period.end,
      rentKrw: period.rentKrw,
      depositKrw,
      commissionKrw,
      payoutKrw: period.rentKrw - commissionKrw + depositKrw,
    };
  });
}
