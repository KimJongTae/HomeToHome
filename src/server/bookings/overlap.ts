import type { Prisma } from "@/generated/prisma/client";

/**
 * Bookings that block a room during [qIn, qOut) (half-open overlap):
 * - CONFIRMED always blocks (it keeps its old paymentDeadline).
 * - AWAITING_PAYMENT blocks until its paymentDeadline passes; a null deadline never
 *   expires (domain passed()).
 * Shared by addRoomBlock and searchRooms so both apply the same rule.
 */
export function liveBookingOverlapWhere(qIn: Date, qOut: Date, now: Date): Prisma.BookingWhereInput {
  return {
    checkIn: { lt: qOut },
    checkOut: { gt: qIn },
    OR: [
      { status: "CONFIRMED" },
      {
        status: "AWAITING_PAYMENT",
        OR: [{ paymentDeadline: null }, { paymentDeadline: { gt: now } }],
      },
    ],
  };
}

/** RoomBlock rows overlapping [qIn, qOut); block end dates are exclusive. */
export function roomBlockOverlapWhere(qIn: Date, qOut: Date): Prisma.RoomBlockWhereInput {
  return { startDate: { lt: qOut }, endDate: { gt: qIn } };
}

const requestedLive = (now: Date): Prisma.BookingWhereInput => ({
  status: "REQUESTED",
  OR: [{ hostResponseDeadline: null }, { hostResponseDeadline: { gt: now } }],
});

/** REQUESTED bookings still awaiting the host (response deadline not passed) overlapping [qIn, qOut). */
export function requestedOverlapWhere(qIn: Date, qOut: Date, now: Date): Prisma.BookingWhereInput {
  return { checkIn: { lt: qOut }, checkOut: { gt: qIn }, ...requestedLive(now) };
}

/**
 * Not-yet-paid bookings that count as a guest's live request for duplicate detection:
 * unexpired REQUESTED or unexpired AWAITING_PAYMENT overlapping [qIn, qOut).
 */
export function pendingOverlapWhere(qIn: Date, qOut: Date, now: Date): Prisma.BookingWhereInput {
  return {
    checkIn: { lt: qOut },
    checkOut: { gt: qIn },
    OR: [
      requestedLive(now),
      { status: "AWAITING_PAYMENT", OR: [{ paymentDeadline: null }, { paymentDeadline: { gt: now } }] },
    ],
  };
}
