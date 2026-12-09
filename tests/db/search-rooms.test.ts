import { describe, expect, it } from "vitest";
import { bookingData, db } from "./setup";
import { searchRooms } from "@/server/search/search-rooms";
import type { SearchQuery } from "@/domain/search-query";

const now = new Date("2027-02-01T00:00:00Z");
const ADDRESS = "17 Secret-ro Exact Address";

type Seed = Record<number, string>; // n -> roomId

async function seedHost() {
  const user = await db.user.create({
    data: { email: `host-${crypto.randomUUID()}@example.com`, isHost: true },
  });
  const profile = await db.hostProfile.create({ data: { userId: user.id } });
  const guest = await db.user.create({
    data: { email: `guest-${crypto.randomUUID()}@example.com` },
  });
  return { hostId: profile.id, guestId: guest.id };
}

async function mkRoom(
  hostId: string,
  o: {
    propStatus?: "PUBLISHED" | "DRAFT";
    roomStatus?: string;
    district?: string;
    gender?: "ANY" | "MALE_ONLY" | "FEMALE_ONLY";
    rent?: number;
    availableFrom?: string;
    name?: string;
    type?: "PRIVATE" | "SHARED" | "STUDIO";
    maxOccupants?: number;
    roomPhotos?: string[];
    propPhotos?: string[];
  } = {},
) {
  const property = await db.property.create({
    data: {
      hostId, title: o.name ?? "prop", description: "d", address: ADDRESS,
      district: o.district ?? "Mapo-gu", lat: 37.55, lng: 126.92,
      genderPolicy: o.gender ?? "ANY", status: o.propStatus ?? "PUBLISHED",
      photos: o.propPhotos ?? [],
    },
  });
  const room = await db.room.create({
    data: {
      propertyId: property.id, name: o.name ?? "room", type: o.type ?? "PRIVATE",
      monthlyRentKrw: o.rent ?? 600000, depositKrw: 1000000,
      availableFrom: new Date(o.availableFrom ?? "2027-03-01"),
      status: o.roomStatus ?? "ACTIVE", maxOccupants: o.maxOccupants ?? 1,
      photos: o.roomPhotos ?? [],
    },
  });
  return room.id;
}

async function seed8(): Promise<Seed> {
  const { hostId, guestId } = await seedHost();
  const s: Seed = {};
  s[1] = await mkRoom(hostId);
  s[2] = await mkRoom(hostId, { propStatus: "DRAFT" });
  s[3] = await mkRoom(hostId, { roomStatus: "INACTIVE" });
  s[4] = await mkRoom(hostId);
  await db.booking.create({ data: bookingData(s[4], guestId, "2027-03-20", "2027-04-20", "CONFIRMED") });
  s[5] = await mkRoom(hostId);
  await db.booking.create({
    data: {
      ...bookingData(s[5], guestId, "2027-03-20", "2027-04-20", "AWAITING_PAYMENT"),
      paymentDeadline: new Date("2027-01-31T00:00:00Z"),
    },
  });
  s[6] = await mkRoom(hostId);
  await db.roomBlock.create({
    data: { roomId: s[6], startDate: new Date("2027-04-01"), endDate: new Date("2027-04-05") },
  });
  s[7] = await mkRoom(hostId, { availableFrom: "2027-04-01" });
  s[8] = await mkRoom(hostId, { district: "Gangnam-gu", gender: "MALE_ONLY", rent: 1200000 });
  return s;
}

const base: SearchQuery = { page: 1 };
const dated: SearchQuery = { ...base, checkIn: "2027-03-15", checkOut: "2027-05-24" };

function ids(results: { roomId: string }[]) {
  return results.map((r) => r.roomId).sort();
}
function want(s: Seed, ...ns: number[]) {
  return ns.map((n) => s[n]!).sort();
}

describe("searchRooms", () => {
  it("dated search returns rooms 1, 5, 8 with stay totals", async () => {
    const s = await seed8();
    const r = await searchRooms(db, dated, now);
    expect(ids(r.results)).toEqual(want(s, 1, 5, 8));
    expect(r.total).toBe(3);
    expect(r.page).toBe(1);
    expect(r.pageSize).toBe(20);
    const r1 = r.results.find((x) => x.roomId === s[1])!;
    expect(r1.stayTotalKrw).toBe(1_380_000 + 1_000_000);
    // sorted by rent asc: 600k rooms first, 1.2M last
    expect(r.results[r.results.length - 1]!.roomId).toBe(s[8]);
  });

  it("filters by district, gender, maxRent", async () => {
    const s = await seed8();
    expect(ids((await searchRooms(db, { ...dated, district: "Mapo-gu" }, now)).results))
      .toEqual(want(s, 1, 5));
    expect(ids((await searchRooms(db, { ...dated, gender: "female" }, now)).results))
      .toEqual(want(s, 1, 5));
    expect(ids((await searchRooms(db, { ...dated, maxRent: 1_000_000 }, now)).results))
      .toEqual(want(s, 1, 5));
  });

  it("undated search returns 1,4,5,6,7,8 with null stay totals", async () => {
    const s = await seed8();
    const r = await searchRooms(db, base, now);
    expect(ids(r.results)).toEqual(want(s, 1, 4, 5, 6, 7, 8));
    expect(r.results.every((x) => x.stayTotalKrw === null)).toBe(true);
  });

  it("never exposes address/lat/lng in property DTOs", async () => {
    await seed8();
    for (const q of [dated, base]) {
      const r = await searchRooms(db, q, now);
      expect(r.results.length).toBeGreaterThan(0);
      for (const x of r.results) {
        const keys = Object.keys(x.property);
        expect(keys).not.toContain("address");
        expect(keys).not.toContain("lat");
        expect(keys).not.toContain("lng");
        expect(x.property.approx).not.toBeNull();
      }
      expect(JSON.stringify(r.results)).not.toContain(ADDRESS);
    }
  });

  it("approx is null without coordinates", async () => {
    const { hostId } = await seedHost();
    const roomId = await mkRoom(hostId);
    await db.property.updateMany({ data: { lat: null, lng: null } });
    const r = await searchRooms(db, base, now);
    expect(r.results.find((x) => x.roomId === roomId)!.property.approx).toBeNull();
  });

  it("AWAITING_PAYMENT with future deadline hides the room; REQUESTED/CANCELLED do not", async () => {
    const { hostId, guestId } = await seedHost();
    const future = await mkRoom(hostId);
    const requested = await mkRoom(hostId);
    const cancelled = await mkRoom(hostId);
    const nullDeadline = await mkRoom(hostId);
    await db.booking.create({
      data: {
        ...bookingData(future, guestId, "2027-03-20", "2027-04-20", "AWAITING_PAYMENT"),
        paymentDeadline: new Date("2027-02-02T00:00:00Z"),
      },
    });
    await db.booking.create({
      data: { ...bookingData(requested, guestId, "2027-03-20", "2027-04-20", "REQUESTED") },
    });
    await db.booking.create({
      data: { ...bookingData(cancelled, guestId, "2027-03-20", "2027-04-20", "CANCELLED") },
    });
    await db.booking.create({
      data: bookingData(nullDeadline, guestId, "2027-03-20", "2027-04-20", "AWAITING_PAYMENT"),
    });
    const r = await searchRooms(db, dated, now);
    expect(ids(r.results)).toEqual([requested, cancelled].sort());
  });

  it("half-open ranges: adjacent bookings and blocks do not conflict", async () => {
    const { hostId, guestId } = await seedHost();
    const adj = await mkRoom(hostId);
    await db.booking.create({
      data: bookingData(adj, guestId, "2027-02-20", "2027-03-15", "CONFIRMED"),
    });
    await db.roomBlock.create({
      data: { roomId: adj, startDate: new Date("2027-05-24"), endDate: new Date("2027-06-10") },
    });
    const r = await searchRooms(db, dated, now);
    expect(ids(r.results)).toEqual([adj]);
  });

  it("filters roomType and occupants", async () => {
    const { hostId } = await seedHost();
    const studio = await mkRoom(hostId, { type: "STUDIO", maxOccupants: 3 });
    await mkRoom(hostId, { type: "PRIVATE", maxOccupants: 1 });
    expect(ids((await searchRooms(db, { ...base, roomType: "STUDIO" }, now)).results)).toEqual([studio]);
    expect(ids((await searchRooms(db, { ...base, occupants: 2 }, now)).results)).toEqual([studio]);
  });

  it("uses room photo, falling back to property photo, then null", async () => {
    const { hostId } = await seedHost();
    const a = await mkRoom(hostId, { rent: 1, roomPhotos: ["r1.jpg"], propPhotos: ["p1.jpg"] });
    const b = await mkRoom(hostId, { rent: 2, propPhotos: ["p2.jpg"] });
    const c = await mkRoom(hostId, { rent: 3 });
    const r = await searchRooms(db, base, now);
    const by = (id: string) => r.results.find((x) => x.roomId === id)!;
    expect(by(a).photo).toBe("r1.jpg");
    expect(by(a).property.photo).toBe("p1.jpg");
    expect(by(b).photo).toBe("p2.jpg");
    expect(by(c).photo).toBeNull();
    expect(by(c).property.photo).toBeNull();
  });

  it("pages: 25 rooms -> page 2 has 5, total 25; past the end is empty", async () => {
    const { hostId } = await seedHost();
    for (let i = 0; i < 25; i++) await mkRoom(hostId, { rent: 500000 + i });
    const p2 = await searchRooms(db, { ...base, page: 2 }, now);
    expect(p2.results).toHaveLength(5);
    expect(p2.total).toBe(25);
    expect(p2.page).toBe(2);
    const p1 = await searchRooms(db, base, now);
    expect(p1.results).toHaveLength(20);
    const rents = p1.results.map((x) => x.monthlyRentKrw);
    expect(rents).toEqual([...rents].sort((a, b) => a - b));
    const p9 = await searchRooms(db, { ...base, page: 9 }, now);
    expect(p9.results).toEqual([]);
    expect(p9.total).toBe(25);
  });
});
