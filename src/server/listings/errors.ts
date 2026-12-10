import "server-only";
export type ListingErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  /** The block overlaps a live booking OR an existing block of the same room. */
  | "BLOCK_CONFLICTS_BOOKING"
  | "PHOTO_LIMIT"
  | "INVALID_PHOTO_URL"
  /** The row changed after the caller read it (optimistic concurrency check). */
  | "STALE";

export class ListingError extends Error {
  constructor(
    public readonly code: ListingErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "ListingError";
  }
}
