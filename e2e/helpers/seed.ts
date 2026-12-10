import { randomUUID } from "node:crypto";
import pg from "pg";

export type PendingProperty = { id: string; hostEmail: string; title: string };

/**
 * Inserts a host user, HostProfile, a PENDING_REVIEW property with a pin and a photo,
 * and one active room directly into the test DB.
 */
export async function seedPendingProperty(title: string): Promise<PendingProperty> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const hostEmail = `seed-host-${randomUUID()}@example.com`;
  const userId = randomUUID();
  const hostId = randomUUID();
  const id = randomUUID();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO "User" (id, email, "isHost", "updatedAt") VALUES ($1, $2, true, now())`,
      [userId, hostEmail],
    );
    await client.query(
      `INSERT INTO "HostProfile" (id, "userId", "updatedAt") VALUES ($1, $2, now())`,
      [hostId, userId],
    );
    await client.query(
      `INSERT INTO "Property" (id, "hostId", title, description, address, district, lat, lng,
         photos, amenities, status, "updatedAt")
       VALUES ($1, $2, $3, 'Seeded description', '77 Exact-ro, Mapo-gu', 'Mapo-gu', 37.5563, 126.922,
         ARRAY['/uploads/seed.jpg'], ARRAY[]::text[], 'PENDING_REVIEW', now())`,
      [id, hostId, title],
    );
    await client.query(
      `INSERT INTO "Room" (id, "propertyId", name, type, "monthlyRentKrw", "depositKrw",
         "availableFrom", "maxOccupants", photos, status, "updatedAt")
       VALUES ($1, $2, 'Seed Room', 'PRIVATE', 650000, 1200000, '2027-04-01', 1, ARRAY[]::text[], 'ACTIVE', now())`,
      [randomUUID(), id],
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    await client.end();
  }
  return { id, hostEmail, title };
}

export type PublishedProperty = { id: string; title: string; hostEmail: string };

/** Inserts a PUBLISHED Mapo property (address '123 Secret-ro') with one ACTIVE room and a photo. */
export async function seedPublishedProperty(title: string): Promise<PublishedProperty> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const hostEmail = `pub-host-${randomUUID()}@example.com`;
  const userId = randomUUID();
  const hostId = randomUUID();
  const id = randomUUID();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO "User" (id, email, "isHost", "updatedAt") VALUES ($1, $2, true, now())`,
      [userId, hostEmail],
    );
    await client.query(
      `INSERT INTO "HostProfile" (id, "userId", "updatedAt") VALUES ($1, $2, now())`,
      [hostId, userId],
    );
    await client.query(
      `INSERT INTO "Property" (id, "hostId", title, description, address, district, lat, lng,
         photos, amenities, status, "updatedAt")
       VALUES ($1, $2, $3, 'Public description', '123 Secret-ro', 'Mapo-gu', 37.556312, 126.922047,
         ARRAY['/uploads/seed.jpg'], ARRAY['Wi-Fi'], 'PUBLISHED', now())`,
      [id, hostId, title],
    );
    await client.query(
      `INSERT INTO "Room" (id, "propertyId", name, type, "monthlyRentKrw", "depositKrw",
         "availableFrom", "maxOccupants", photos, status, "updatedAt")
       VALUES ($1, $2, 'Room A', 'PRIVATE', 600000, 1000000, '2027-03-01', 1, ARRAY[]::text[], 'ACTIVE', now())`,
      [randomUUID(), id],
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    await client.end();
  }
  return { id, title, hostEmail };
}
