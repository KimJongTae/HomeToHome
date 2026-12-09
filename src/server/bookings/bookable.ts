import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { compareLocalDate, fromDbDate, toDbDate, type LocalDate } from "@/domain/local-date";
import { lockProperty } from "@/server/listings/readiness";
import { liveBookingOverlapWhere, roomBlockOverlapWhere } from "./overlap";
import { BookingError } from "./errors";

/** Row lock on a room (lock order: Property -> Room -> Booking). */
export async function lockRoom(tx: Prisma.TransactionClient, roomId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${roomId} FOR UPDATE`;
}

/** Locks Property then Room of the booking, then re-reads the booking under the locks. */
export async function loadBookingLocked(tx: Prisma.TransactionClient, bookingId: string) {
  const head = await tx.booking.findUnique({
    where: { id: bookingId },
    select: { roomId: true, room: { select: { propertyId: true } } },
  });
  if (!head) throw new BookingError("NOT_FOUND");
  await lockProperty(tx, head.room.propertyId);
  await lockRoom(tx, head.roomId);
  const booking = await tx.booking.findUnique({
    where: { id: bookingId },
    include: { room: { include: { property: { include: { host: true } } } } },
  });
  if (!booking) throw new BookingError("NOT_FOUND");
  return booking;
}

/**
 * Throws unless the room can be booked for [checkIn, checkOut):
 * NOT_BOOKABLE     - property not PUBLISHED or room not ACTIVE
 * ROOM_UNAVAILABLE - availableFrom is after check-in, or a block / live booking overlaps.
 * Call inside a transaction (after locking Room for write paths).
 */
export async function assertRoomBookable(
  tx: Prisma.TransactionClient,
  roomId: string,
  checkIn: LocalDate,
  checkOut: LocalDate,
  now: Date,
  opts: { excludeBookingId?: string } = {},
) {
  const room = await tx.room.findUnique({ where: { id: roomId }, include: { property: true } });
  if (!room) throw new BookingError("NOT_FOUND");
  const property = room.property;
  if (property.status !== "PUBLISHED" || room.status !== "ACTIVE") {
    throw new BookingError("NOT_BOOKABLE");
  }
  if (compareLocalDate(fromDbDate(room.availableFrom), checkIn) > 0) {
    throw new BookingError("ROOM_UNAVAILABLE", "room not available yet");
  }
  const start = toDbDate(checkIn);
  const end = toDbDate(checkOut);
  const blocked = await tx.roomBlock.count({
    where: { roomId, ...roomBlockOverlapWhere(start, end) },
  });
  if (blocked > 0) throw new BookingError("ROOM_UNAVAILABLE", "blocked");
  const live = await tx.booking.count({
    where: {
      roomId,
      ...(opts.excludeBookingId ? { id: { not: opts.excludeBookingId } } : {}),
      ...liveBookingOverlapWhere(start, end, now),
    },
  });
  if (live > 0) throw new BookingError("ROOM_UNAVAILABLE", "overlaps a booking");
  return { room, property };
}
