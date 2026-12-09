import { compareLocalDate, diffDays, type LocalDate } from './local-date';
import type { PriceBreakdown } from './pricing';

export type CancellationPolicy = { fullRefundDaysBeforeCheckIn: number };

export const DEFAULT_CANCELLATION_POLICY: CancellationPolicy = { fullRefundDaysBeforeCheckIn: 30 };

export type RefundQuote = {
  refundRentKrw: number;
  refundDepositKrw: number;
  refundTotalKrw: number;
  hostRentKrw: number;
  rule: 'FULL' | 'MINUS_FIRST_MONTH' | 'AFTER_MOVE_IN';
};

function build(
  rule: RefundQuote['rule'],
  refundRentKrw: number,
  refundDepositKrw: number,
  rentKrw: number,
): RefundQuote {
  return {
    rule,
    refundRentKrw,
    refundDepositKrw,
    refundTotalKrw: refundRentKrw + refundDepositKrw,
    hostRentKrw: rentKrw - refundRentKrw,
  };
}

export function quoteCancellation(input: {
  breakdown: PriceBreakdown;
  checkIn: LocalDate;
  cancelDate: LocalDate;
  policy: CancellationPolicy;
}): RefundQuote {
  const { breakdown, checkIn, cancelDate, policy } = input;
  const daysBefore = diffDays(cancelDate, checkIn);

  if (daysBefore >= policy.fullRefundDaysBeforeCheckIn) {
    return build('FULL', breakdown.rentKrw, breakdown.depositKrw, breakdown.rentKrw);
  }
  if (daysBefore > 0) {
    const firstRent = breakdown.periods[0]?.rentKrw ?? 0;
    return build('MINUS_FIRST_MONTH', breakdown.rentKrw - firstRent, breakdown.depositKrw, breakdown.rentKrw);
  }
  const refundRent = breakdown.periods
    .filter((p) => compareLocalDate(p.start, cancelDate) > 0)
    .reduce((sum, p) => sum + p.rentKrw, 0);
  // On check-in day the first payout (which includes the deposit) is not released
  // until check-in + 24h, so the platform still holds the deposit and refunds it.
  const refundDeposit = daysBefore === 0 ? breakdown.depositKrw : 0;
  return build('AFTER_MOVE_IN', refundRent, refundDeposit, breakdown.rentKrw);
}
