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
