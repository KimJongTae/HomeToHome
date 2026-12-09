import type { PrismaClient } from "@/generated/prisma/client";
import {
  roomBlockInputSchema,
  roomInputSchema,
  type RoomBlockInput,
  type RoomInput,
} from "@/domain/listing-rules";
import { PropertyRuleError } from "@/domain/listing-rules";
import { toDbDate } from "@/domain/local-date";
import { ListingError } from "./errors";
import { lockProperty, MUST_STAY_READY } from "./readiness";

export async function createRoom(
  db: PrismaClient,
  hostProfileId: string,
  propertyId: string,
  input: RoomInput,
): Promise<{ id: string }> {
  const data = roomInputSchema.parse(input);
  const property = await db.property.findUnique({
    where: { id: propertyId },
    select: { hostId: true },
  });
  if (!property) throw new ListingError("NOT_FOUND");
  if (property.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");
  return db.room.create({
    data: {
      propertyId,
      name: data.name,
      type: data.type,
      monthlyRentKrw: data.monthlyRentKrw,
      depositKrw: data.depositKrw,
      availableFrom: toDbDate(data.availableFrom),
      maxOccupants: data.maxOccupants,
      status: "ACTIVE",
    },
    select: { id: true },
  });
}

async function assertOwnsRoom(db: PrismaClient, hostProfileId: string, roomId: string) {
  const room = await db.room.findUnique({
    where: { id: roomId },
    select: { property: { select: { hostId: true } } },
  });
  if (!room) throw new ListingError("NOT_FOUND");
  if (room.property.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");
}

export async function updateRoom(
  db: PrismaClient,
  hostProfileId: string,
  roomId: string,
  input: RoomInput,
): Promise<void> {
  const data = roomInputSchema.parse(input);
  await assertOwnsRoom(db, hostProfileId, roomId);
  await db.room.updateMany({
    where: { id: roomId, property: { hostId: hostProfileId } },
    data: {
      name: data.name,
      type: data.type,
      monthlyRentKrw: data.monthlyRentKrw,
      depositKrw: data.depositKrw,
      availableFrom: toDbDate(data.availableFrom),
      maxOccupants: data.maxOccupants,
    },
  });
}

/**
 * Activates or deactivates a room. Deactivating the last ACTIVE room of a
 * PENDING_REVIEW or PUBLISHED property throws PropertyRuleError NOT_READY.
 */
export async function setRoomActive(
  db: PrismaClient,
  hostProfileId: string,
  roomId: string,
  active: boolean,
): Promise<void> {
  const owner = await db.room.findUnique({
    where: { id: roomId },
    select: { propertyId: true, property: { select: { hostId: true } } },
  });
  if (!owner) throw new ListingError("NOT_FOUND");
  if (owner.property.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");
  const { propertyId } = owner;

  await db.$transaction(async (tx) => {
    // Same lock as submit/approve, so readiness cannot change under a review.
    await lockProperty(tx, propertyId);
    if (!active) {
      const p = await tx.property.findUnique({ where: { id: propertyId }, select: { status: true } });
      if (p && MUST_STAY_READY.has(p.status)) {
        const otherActive = await tx.room.count({
          where: { propertyId, status: "ACTIVE", id: { not: roomId } },
        });
        if (otherActive === 0) {
          throw new PropertyRuleError("NOT_READY", "A listing under review or published needs an active room");
        }
      }
    }
    await tx.room.updateMany({
      where: { id: roomId, property: { hostId: hostProfileId } },
      data: { status: active ? "ACTIVE" : "INACTIVE" },
    });
  });
}

/**
 * Blocks a date range [startDate, endDate). Fails with BLOCK_CONFLICTS_BOOKING when it
 * overlaps (half-open ranges) a CONFIRMED booking, an AWAITING_PAYMENT booking whose
 * paymentDeadline is still in the future, or an existing block of the same room.
 */
export async function addRoomBlock(
  db: PrismaClient,
  hostProfileId: string,
  roomId: string,
  input: RoomBlockInput,
  now: Date,
): Promise<{ id: string }> {
  const data = roomBlockInputSchema.parse(input);
  const start = toDbDate(data.startDate);
  const end = toDbDate(data.endDate);
  return db.$transaction(async (tx) => {
    // Serialize concurrent block creation for the same room.
    await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${roomId} FOR UPDATE`;
    const room = await tx.room.findUnique({
      where: { id: roomId },
      select: { property: { select: { hostId: true } } },
    });
    if (!room) throw new ListingError("NOT_FOUND");
    if (room.property.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");

    const bookingConflict = await tx.booking.count({
      where: {
        roomId,
        checkIn: { lt: end },
        checkOut: { gt: start },
        // CONFIRMED always blocks (it keeps its old paymentDeadline). AWAITING_PAYMENT
        // blocks until its deadline passes; a null deadline never expires (domain passed()).
        OR: [
          { status: "CONFIRMED" },
          {
            status: "AWAITING_PAYMENT",
            OR: [{ paymentDeadline: null }, { paymentDeadline: { gt: now } }],
          },
        ],
      },
    });
    const blockConflict = await tx.roomBlock.count({
      where: { roomId, startDate: { lt: end }, endDate: { gt: start } },
    });
    if (bookingConflict > 0 || blockConflict > 0) {
      throw new ListingError("BLOCK_CONFLICTS_BOOKING");
    }
    return tx.roomBlock.create({
      data: { roomId, startDate: start, endDate: end, reason: data.reason ?? null },
      select: { id: true },
    });
  });
}

export async function removeRoomBlock(
  db: PrismaClient,
  hostProfileId: string,
  blockId: string,
): Promise<void> {
  const block = await db.roomBlock.findUnique({
    where: { id: blockId },
    select: { room: { select: { property: { select: { hostId: true } } } } },
  });
  if (!block) throw new ListingError("NOT_FOUND");
  if (block.room.property.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");
  await db.roomBlock.deleteMany({
    where: { id: blockId, room: { property: { hostId: hostProfileId } } },
  });
}
