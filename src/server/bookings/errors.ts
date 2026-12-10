import "server-only";

export type BookingErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "NOT_BOOKABLE"
  | "ROOM_UNAVAILABLE"
  | "TOO_MANY_OCCUPANTS"
  | "INVALID_OCCUPANTS"
  | "CHECK_IN_TOO_SOON"
  | "OWN_LISTING"
  | "DUPLICATE_REQUEST"
  | "TERMS_NOT_ACCEPTED"
  | "BOOKING_CONFLICT";

export class BookingError extends Error {
  constructor(
    public readonly code: BookingErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "BookingError";
  }
}

/**
 * True when `err` is Postgres 23P01 (exclusion_violation), e.g. booking_no_overlap.
 * Prisma 7 + adapter-pg surfaces the SQLSTATE at meta.driverAdapterError.cause.originalCode;
 * the cause chain is walked as a fallback for raw driver errors (`code`).
 */
export function isExclusionViolation(err: unknown): boolean {
  const seen = new Set<unknown>();
  let cur: unknown = err;
  while (cur && typeof cur === "object" && !seen.has(cur)) {
    seen.add(cur);
    const e = cur as {
      code?: unknown;
      originalCode?: unknown;
      meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
      cause?: unknown;
    };
    if (
      e.meta?.driverAdapterError?.cause?.originalCode === "23P01" ||
      e.originalCode === "23P01" ||
      e.code === "23P01"
    ) {
      return true;
    }
    cur = e.cause;
  }
  return false;
}
