import { calculateStay, StayRuleError } from './pricing';
import { isSeoulDistrict } from './districts';
import { parseLocalDate, type LocalDate } from './local-date';
import { roomTypeSchema, type RoomType } from './listing-rules';

export type SearchQuery = {
  checkIn?: LocalDate;
  checkOut?: LocalDate;
  district?: string;
  minRent?: number;
  maxRent?: number;
  gender?: 'female' | 'male';
  roomType?: RoomType;
  occupants?: number;
  page: number;
};

export type SearchQueryIssue =
  | 'INVALID_DATE'
  | 'INVALID_RANGE'
  | 'STAY_TOO_SHORT'
  | 'STAY_TOO_LONG'
  | 'UNKNOWN_DISTRICT';

/** Above the domain max (20,000,000) and safely inside int4. */
const MAX_RENT_KRW = 100_000_000;
const MAX_PAGE = 1000;

type Params = Record<string, string | string[] | undefined>;

function first(params: Params, key: string): string | undefined {
  const v = params[key];
  const s = Array.isArray(v) ? v[0] : v;
  return s === undefined || s === '' ? undefined : s;
}

function toInt(s: string | undefined): number | undefined {
  if (s === undefined || !/^\d+$/.test(s)) return undefined;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : undefined;
}

function parseDates(
  checkInRaw: string | undefined,
  checkOutRaw: string | undefined,
): { dates?: { checkIn: LocalDate; checkOut: LocalDate }; issue?: SearchQueryIssue } {
  if (checkInRaw === undefined && checkOutRaw === undefined) return {};
  if (checkInRaw === undefined || checkOutRaw === undefined) return { issue: 'INVALID_RANGE' };
  let checkIn: LocalDate;
  let checkOut: LocalDate;
  try {
    checkIn = parseLocalDate(checkInRaw);
    checkOut = parseLocalDate(checkOutRaw);
  } catch {
    return { issue: 'INVALID_DATE' };
  }
  try {
    calculateStay({ checkIn, checkOut, monthlyRentKrw: 0, depositKrw: 0 });
  } catch (e) {
    if (e instanceof StayRuleError) return { issue: e.code };
    throw e;
  }
  return { dates: { checkIn, checkOut } };
}

export function parseSearchQuery(params: Params): { query: SearchQuery; issues: SearchQueryIssue[] } {
  const issues: SearchQueryIssue[] = [];
  const query: SearchQuery = { page: 1 };

  const { dates, issue } = parseDates(first(params, 'checkIn'), first(params, 'checkOut'));
  if (issue) issues.push(issue);
  if (dates) {
    query.checkIn = dates.checkIn;
    query.checkOut = dates.checkOut;
  }

  const district = first(params, 'district');
  if (district !== undefined) {
    if (isSeoulDistrict(district)) query.district = district;
    else issues.push('UNKNOWN_DISTRICT');
  }

  const rent = (key: string) => {
    const n = toInt(first(params, key));
    return n !== undefined && n <= MAX_RENT_KRW ? n : undefined;
  };
  const minRent = rent('minRent');
  const maxRent = rent('maxRent');
  if (minRent !== undefined && maxRent !== undefined && minRent > maxRent) {
    // contradictory range: drop both silently
  } else {
    if (minRent !== undefined) query.minRent = minRent;
    if (maxRent !== undefined) query.maxRent = maxRent;
  }

  const gender = first(params, 'gender');
  if (gender === 'female' || gender === 'male') query.gender = gender;

  const roomType = roomTypeSchema.safeParse(first(params, 'roomType'));
  if (roomType.success) query.roomType = roomType.data;

  const occupants = toInt(first(params, 'occupants'));
  if (occupants !== undefined && occupants >= 1 && occupants <= 10) query.occupants = occupants;

  const page = toInt(first(params, 'page'));
  if (page !== undefined && page >= 1) query.page = Math.min(page, MAX_PAGE);

  return { query, issues };
}
