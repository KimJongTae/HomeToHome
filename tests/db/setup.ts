import "dotenv/config";
import { afterAll, beforeEach } from "vitest";
import { createPrismaClient } from "@/server/db";
import { assertTestDatabase } from "../test-db-guard";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL is not set");
// Refuse to truncate anything but a dedicated test database.
assertTestDatabase(url, process.env.DATABASE_URL);

export const db = createPrismaClient(url);

const TABLES = [
  "Session", "Account", "Verification",
  "EmailLog", "WebhookEvent", "Refund", "Payout", "Payment", "Booking",
  "RoomBlock", "Room", "Property", "HostProfile", "User", "PolicySetting",
];

beforeEach(async () => {
  await db.$executeRawUnsafe(
    `TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`,
  );
});

afterAll(async () => {
  await db.$disconnect();
});

/** Creates a user -> host -> property -> room chain and returns ids. */
export async function seedRoom() {
  const host = await db.user.create({
    data: { email: `host-${crypto.randomUUID()}@example.com`, isHost: true },
  });
  const guest = await db.user.create({
    data: { email: `guest-${crypto.randomUUID()}@example.com` },
  });
  const profile = await db.hostProfile.create({ data: { userId: host.id } });
  const property = await db.property.create({
    data: {
      hostId: profile.id, title: "t", description: "d", address: "a", district: "Mapo-gu",
    },
  });
  const room = await db.room.create({
    data: {
      propertyId: property.id, name: "r", type: "PRIVATE",
      monthlyRentKrw: 600000, depositKrw: 1000000,
      availableFrom: new Date("2027-01-01"),
    },
  });
  return { roomId: room.id, guestId: guest.id };
}

export function bookingData(
  roomId: string, guestId: string, checkIn: string, checkOut: string,
  status: "REQUESTED" | "AWAITING_PAYMENT" | "CONFIRMED" | "CANCELLED" = "CONFIRMED",
) {
  return {
    roomId, guestId, status,
    checkIn: new Date(checkIn), checkOut: new Date(checkOut),
    priceSnapshot: {}, commissionRate: "0.1000",
  };
}

/**
 * Postgres SQLSTATE behind a Prisma error: adapter-pg errors carry it at
 * meta.driverAdapterError.cause.originalCode (23P01 exclusion, 23514 check, and
 * 23505 for unique violations, whose Prisma code is P2002). Falls back to the Prisma code.
 */
export function errorCode(e: unknown): string | undefined {
  const err = e as {
    code?: string;
    meta?: { driverAdapterError?: { cause?: { originalCode?: string } } };
  };
  return err.meta?.driverAdapterError?.cause?.originalCode ?? err.code;
}

/** Creates two hosts (each with a HostProfile) and one guest. */
export async function seedTwoHosts() {
  const mk = async (label: string) => {
    const user = await db.user.create({
      data: { email: `${label}-${crypto.randomUUID()}@example.com`, isHost: true },
    });
    const profile = await db.hostProfile.create({ data: { userId: user.id } });
    return { userId: user.id, hostProfileId: profile.id };
  };
  const hostA = await mk("hosta");
  const hostB = await mk("hostb");
  const guest = await db.user.create({
    data: { email: `guest-${crypto.randomUUID()}@example.com` },
  });
  return { hostA, hostB, guestId: guest.id };
}
