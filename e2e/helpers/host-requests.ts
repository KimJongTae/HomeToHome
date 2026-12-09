import { randomUUID } from "node:crypto";
import pg from "pg";

export type HostRequestsSeed = {
  hostEmail: string;
  guestEmails: { a: string; b: string; c: string };
  bookingIds: { a: string; b: string; c: string };
  title: string;
};

async function withClient<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** A host user with a HostProfile and no listings. Returns the login email. */
export async function seedHostUser(): Promise<string> {
  const email = `other-host-${randomUUID()}@example.com`;
  await withClient(async (c) => {
    const userId = randomUUID();
    await c.query(`INSERT INTO "User" (id, email, "isHost", "updatedAt") VALUES ($1, $2, true, now())`, [
      userId,
      email,
    ]);
    await c.query(`INSERT INTO "HostProfile" (id, "userId", "updatedAt") VALUES ($1, $2, now())`, [
      randomUUID(),
      userId,
    ]);
  });
  return email;
}

/**
 * Seeds a host with one PUBLISHED property/room and three REQUESTED bookings:
 * A (2027-03-15..2027-05-15) and B (2027-04-01..2027-06-01) overlap, C (2027-08-01..2027-09-01) does not.
 * Response deadlines are in the future, ordered A < B < C.
 */
export async function seedHostRequests(title: string): Promise<HostRequestsSeed> {
  const tag = randomUUID().slice(0, 8);
  const hostEmail = `req-host-${tag}@example.com`;
  const guestEmails = {
    a: `guest-a-${tag}@example.com`,
    b: `guest-b-${tag}@example.com`,
    c: `guest-c-${tag}@example.com`,
  };
  const bookingIds = { a: randomUUID(), b: randomUUID(), c: randomUUID() };
  const snapshot = (total: number) =>
    JSON.stringify({ months: 2, remainingDays: 0, rentKrw: total - 1_000_000, depositKrw: 1_000_000, totalKrw: total });

  await withClient(async (c) => {
    const hostUserId = randomUUID();
    const hostId = randomUUID();
    const propertyId = randomUUID();
    const roomId = randomUUID();
    await c.query("BEGIN");
    try {
      await c.query(`INSERT INTO "User" (id, email, "isHost", "updatedAt") VALUES ($1, $2, true, now())`, [
        hostUserId,
        hostEmail,
      ]);
      await c.query(`INSERT INTO "HostProfile" (id, "userId", "updatedAt") VALUES ($1, $2, now())`, [
        hostId,
        hostUserId,
      ]);
      await c.query(
        `INSERT INTO "Property" (id, "hostId", title, description, address, district, lat, lng,
           photos, amenities, status, "updatedAt")
         VALUES ($1, $2, $3, 'Request description', '5 Hidden-ro', 'Mapo-gu', 37.556312, 126.922047,
           ARRAY['/uploads/seed.jpg'], ARRAY['Wi-Fi'], 'PUBLISHED', now())`,
        [propertyId, hostId, title],
      );
      await c.query(
        `INSERT INTO "Room" (id, "propertyId", name, type, "monthlyRentKrw", "depositKrw",
           "availableFrom", "maxOccupants", photos, status, "updatedAt")
         VALUES ($1, $2, 'Req Room', 'PRIVATE', 600000, 1000000, '2027-01-01', 2, ARRAY[]::text[], 'ACTIVE', now())`,
        [roomId, propertyId],
      );
      const rows: [keyof typeof bookingIds, string, string, number, number][] = [
        ["a", "2027-03-15", "2027-05-15", 2, 2_200_000],
        ["b", "2027-04-01", "2027-06-01", 3, 2_300_000],
        ["c", "2027-08-01", "2027-09-01", 4, 1_600_000],
      ];
      for (const [k, checkIn, checkOut, hours, total] of rows) {
        const guestId = randomUUID();
        await c.query(`INSERT INTO "User" (id, email, name, "updatedAt") VALUES ($1, $2, $3, now())`, [
          guestId,
          guestEmails[k],
          `Guest ${k.toUpperCase()}`,
        ]);
        await c.query(
          `INSERT INTO "Booking" (id, "roomId", "guestId", "checkIn", "checkOut", occupants, status, "priceSnapshot",
             "commissionRate", "hostResponseDeadline", "termsAcceptedAt", "updatedAt")
           VALUES ($1, $2, $3, $4::date, $5::date, 1, 'REQUESTED', $6::jsonb, 0.1000,
             (now() AT TIME ZONE 'UTC') + ($7::int * interval '1 hour'), (now() AT TIME ZONE 'UTC'), now())`,
          [bookingIds[k], roomId, guestId, checkIn, checkOut, snapshot(total), hours],
        );
      }
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    }
  });
  return { hostEmail, guestEmails, bookingIds, title };
}

/** Marks a booking CONFIRMED directly in the test DB (as a successful payment would). */
export async function setConfirmed(bookingId: string): Promise<void> {
  await withClient(async (c) => {
    const { rowCount } = await c.query(
      `UPDATE "Booking" SET status = 'CONFIRMED', "paymentDeadline" = NULL,
         "statusChangedAt" = (now() AT TIME ZONE 'UTC'), "updatedAt" = (now() AT TIME ZONE 'UTC')
       WHERE id = $1`,
      [bookingId],
    );
    if (rowCount !== 1) throw new Error(`Booking ${bookingId} not found`);
  });
}
