import { addMonthsClamped, compareLocalDate, diffDays, type LocalDate } from './local-date';

export type StayPeriod = {
  start: LocalDate;
  end: LocalDate;
  kind: 'MONTH' | 'NIGHTS';
  nights: number;
  rentKrw: number;
};

export type PriceBreakdown = {
  months: number;
  extraNights: number;
  periods: StayPeriod[];
  rentKrw: number;
  depositKrw: number;
  totalKrw: number;
};

export class StayRuleError extends Error {
  code: 'INVALID_RANGE' | 'STAY_TOO_SHORT' | 'STAY_TOO_LONG';
  constructor(code: StayRuleError['code'], message?: string) {
    super(message ?? code);
    this.name = 'StayRuleError';
    this.code = code;
  }
}

const MAX_MONTHS = 6;

export function calculateStay(input: {
  checkIn: LocalDate;
  checkOut: LocalDate;
  monthlyRentKrw: number;
  depositKrw: number;
}): PriceBreakdown {
  const { checkIn, checkOut, monthlyRentKrw, depositKrw } = input;
  if (compareLocalDate(checkOut, checkIn) <= 0) throw new StayRuleError('INVALID_RANGE');
  if (compareLocalDate(checkOut, addMonthsClamped(checkIn, 1)) < 0) throw new StayRuleError('STAY_TOO_SHORT');
  if (compareLocalDate(checkOut, addMonthsClamped(checkIn, MAX_MONTHS)) > 0) throw new StayRuleError('STAY_TOO_LONG');

  const periods: StayPeriod[] = [];
  let months = 0;
  let cursor = checkIn;
  while (months < MAX_MONTHS) {
    const next = addMonthsClamped(checkIn, months + 1);
    if (compareLocalDate(next, checkOut) > 0) break;
    months += 1;
    periods.push({ start: cursor, end: next, kind: 'MONTH', nights: diffDays(cursor, next), rentKrw: monthlyRentKrw });
    cursor = next;
  }

  const extraNights = diffDays(cursor, checkOut);
  let extraRent = 0;
  if (extraNights > 0) {
    extraRent = Math.floor((monthlyRentKrw * extraNights) / 30);
    periods.push({ start: cursor, end: checkOut, kind: 'NIGHTS', nights: extraNights, rentKrw: extraRent });
  }

  const rentKrw = months * monthlyRentKrw + extraRent;
  return { months, extraNights, periods, rentKrw, depositKrw, totalKrw: rentKrw + depositKrw };
}
