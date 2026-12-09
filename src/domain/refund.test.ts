import { describe, expect, it } from 'vitest';
import { calculateStay } from './pricing';
import { DEFAULT_CANCELLATION_POLICY, quoteCancellation } from './refund';

const breakdown = calculateStay({
  checkIn: '2027-03-15',
  checkOut: '2027-05-24',
  monthlyRentKrw: 600_000,
  depositKrw: 1_000_000,
});
const checkIn = '2027-03-15';
const quote = (cancelDate: string, policy = DEFAULT_CANCELLATION_POLICY) =>
  quoteCancellation({ breakdown, checkIn, cancelDate, policy });

describe('quoteCancellation', () => {
  it('spec example breakdown is as expected', () => {
    expect(breakdown.rentKrw).toBe(1_380_000);
    expect(breakdown.totalKrw).toBe(2_380_000);
  });

  it('refunds everything 30 days before check-in', () => {
    expect(quote('2027-02-13')).toEqual({
      rule: 'FULL',
      refundRentKrw: 1_380_000,
      refundDepositKrw: 1_000_000,
      refundTotalKrw: 2_380_000,
      hostRentKrw: 0,
    });
  });

  it('keeps the first period 29 days before check-in', () => {
    expect(quote('2027-02-14')).toEqual({
      rule: 'MINUS_FIRST_MONTH',
      refundRentKrw: 780_000,
      refundDepositKrw: 1_000_000,
      refundTotalKrw: 1_780_000,
      hostRentKrw: 600_000,
    });
  });

  it('on check-in day refunds periods starting after cancel date plus the deposit', () => {
    expect(quote('2027-03-15')).toEqual({
      rule: 'AFTER_MOVE_IN',
      refundRentKrw: 780_000,
      refundDepositKrw: 1_000_000,
      refundTotalKrw: 1_780_000,
      hostRentKrw: 600_000,
    });
  });

  it('refunds only the last period when cancelled mid-stay', () => {
    expect(quote('2027-04-20')).toMatchObject({
      rule: 'AFTER_MOVE_IN',
      refundRentKrw: 180_000,
      refundDepositKrw: 0,
      hostRentKrw: 1_200_000,
    });
  });

  it('refunds nothing when the last period has already started', () => {
    expect(quote('2027-05-15')).toMatchObject({
      rule: 'AFTER_MOVE_IN',
      refundRentKrw: 0,
      refundDepositKrw: 0,
      refundTotalKrw: 0,
      hostRentKrw: 1_380_000,
    });
  });

  it('reads the threshold from the policy', () => {
    expect(quote('2027-02-14', { fullRefundDaysBeforeCheckIn: 29 }).rule).toBe('FULL');
    expect(quote('2027-02-13', { fullRefundDaysBeforeCheckIn: 31 }).rule).toBe('MINUS_FIRST_MONTH');
  });

  it('keeps invariants for every cancel date', () => {
    for (const d of ['2027-01-01', '2027-02-13', '2027-02-14', '2027-03-14', '2027-03-15',
      '2027-04-14', '2027-04-15', '2027-04-20', '2027-05-15', '2027-05-30']) {
      const q = quote(d);
      expect(q.refundRentKrw + q.hostRentKrw).toBe(breakdown.rentKrw);
      expect(q.refundTotalKrw).toBe(q.refundRentKrw + q.refundDepositKrw);
    }
  });
});
