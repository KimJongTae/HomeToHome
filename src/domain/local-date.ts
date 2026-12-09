/** Seoul calendar date as 'YYYY-MM-DD'. Never converted to a Date outside this module. */
export type LocalDate = string;

const DAY_MS = 86_400_000;
const SEOUL_OFFSET_MS = 9 * 3_600_000; // KST is UTC+9, no DST

function toUtcMs(d: LocalDate): number {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, day);
}

function fromUtcMs(ms: number): LocalDate {
  const dt = new Date(ms);
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDate(s: string): LocalDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`Invalid local date: ${s}`);
  if (fromUtcMs(toUtcMs(s)) !== s) throw new Error(`Invalid local date: ${s}`);
  return s;
}

export function addDays(d: LocalDate, days: number): LocalDate {
  return fromUtcMs(toUtcMs(d) + days * DAY_MS);
}

export function addMonthsClamped(d: LocalDate, months: number): LocalDate {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = total - ty * 12; // 0-based
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return fromUtcMs(Date.UTC(ty, tm, Math.min(day, lastDay)));
}

export function diffDays(from: LocalDate, to: LocalDate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}

export function compareLocalDate(a: LocalDate, b: LocalDate): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function todayInSeoul(now: Date): LocalDate {
  return fromUtcMs(now.getTime() + SEOUL_OFFSET_MS);
}

/** UTC instant at which the given Seoul calendar date begins (00:00 KST). */
export function seoulMidnightUtc(d: LocalDate): Date {
  return new Date(toUtcMs(d) - SEOUL_OFFSET_MS);
}

/**
 * Conversions for Postgres `@db.Date` columns. Prisma's adapter-pg writes/reads the
 * UTC calendar day of the JS Date, so these are the ONLY sanctioned way to read or
 * write a @db.Date column. Never pass seoulMidnightUtc() into a date column
 * (it is 15:00 UTC of the previous day and would shift the stored date).
 */
export function toDbDate(d: LocalDate): Date {
  return new Date(toUtcMs(d));
}

export function fromDbDate(x: Date): LocalDate {
  return x.toISOString().slice(0, 10);
}
