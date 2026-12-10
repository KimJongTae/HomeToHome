import { describe, expect, it } from "vitest";
import {
  getGuestBooking,
  listGuestBookings,
  listHostRequests,
  listHostTenants,
} from "@/server/bookings/queries";
import { toDbDate } from "@/domain/local-date";
import { db } from "./setup";
import { NOW, rawBooking, seedBookable } from "./booking-helpers";

const ADDRESS = "12 Secret-ro, Mapo-gu, Seoul";
const snap = { totalKrw: 1800000, depositKrw: 1000000, rentKrw: 800000, months: 1 };
const withSnap = <T extends object>(d: T) => ({ ...d, priceSnapshot: snap });

async function seed() {
  const s = await seedBookable();
  await db.property.update({ where: { id: s.propertyId }, data: { address: ADDRESS } });
  return s;
}

describe("guest booking queries", () => {
  it("lazily reports EXPIRED_UNPAID and keeps address/lat/lng out of the list", async () => {
    const s = await seed();
    await db.booking.create({
      data: withSnap(rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "AWAITING_PAYMENT",
        { paymentDeadline: new Date(NOW.getTime() - 1000) })),
    });
    const list = await listGuestBookings(db, s.guestIds[0], NOW);
    expect(list).toHaveLength(1);
    expect(list[0]!.status).toBe("EXPIRED_UNPAID");
    expect(list[0]!.totalKrw).toBe(1800000);
    expect(list[0]!.checkIn).toBe("2027-03-15");
    expect(list[0]!.roomName).toBe("r");
    for (const k of ["address", "lat", "lng"]) expect(list[0]!.property).not.toHaveProperty(k);
    expect(JSON.stringify(list)).not.toContain(ADDRESS);
  });

  it("orders by checkIn descending and excludes other guests", async () => {
    const s = await seed();
    await db.booking.create({ data: withSnap(rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24")) });
    await db.booking.create({ data: withSnap(rawBooking(s.roomId, s.guestIds[0], "2027-08-01", "2027-09-01")) });
    await db.booking.create({ data: withSnap(rawBooking(s.roomId, s.guestIds[1], "2027-06-01", "2027-07-01")) });
    const list = await listGuestBookings(db, s.guestIds[0], NOW);
    expect(list.map((b) => b.checkIn)).toEqual(["2027-08-01", "2027-03-15"]);
  });

  it("reveals the exact address only for CONFIRMED/COMPLETED and only to the owner", async () => {
    const s = await seed();
    const pending = await db.booking.create({
      data: withSnap(rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "AWAITING_PAYMENT",
        { paymentDeadline: new Date(NOW.getTime() + 3600_000) })),
    });
    const confirmed = await db.booking.create({
      data: withSnap(rawBooking(s.roomId, s.guestIds[0], "2027-06-15", "2027-08-24", "CONFIRMED")),
    });
    const done = await db.booking.create({
      data: withSnap(rawBooking(s.roomId, s.guestIds[0], "2026-12-01", "2027-01-15", "CONFIRMED")),
    });
    const p = await getGuestBooking(db, s.guestIds[0], pending.id, NOW);
    expect(p?.exactAddress).toBeNull();
    expect(p?.status).toBe("AWAITING_PAYMENT");
    const c = await getGuestBooking(db, s.guestIds[0], confirmed.id, NOW);
    expect(c?.exactAddress).toBe(ADDRESS);
    expect(c?.depositKrw).toBe(1000000);
    expect(c?.priceSnapshot).toMatchObject({ totalKrw: 1800000 });
    const d = await getGuestBooking(db, s.guestIds[0], done.id, NOW);
    expect(d?.status).toBe("COMPLETED");
    expect(d?.exactAddress).toBe(ADDRESS);
    expect(await getGuestBooking(db, s.guestIds[1], confirmed.id, NOW)).toBeNull();
  });
});

describe("host queries", () => {
  it("listHostRequests: only own, only live REQUESTED, ordered by deadline", async () => {
    const s = await seed();
    const mk = (guest: string, ci: string, co: string, ms: number) =>
      db.booking.create({
        data: withSnap(rawBooking(s.roomId, guest, ci, co, "REQUESTED",
          { hostResponseDeadline: new Date(NOW.getTime() + ms) })),
      });
    const late = await mk(s.guestIds[0], "2027-03-15", "2027-05-24", 20 * 3600_000);
    const soon = await mk(s.guestIds[1], "2027-06-15", "2027-08-24", 2 * 3600_000);
    await mk(s.guestIds[2], "2027-09-15", "2027-10-24", -1000); // expired
    const reqs = await listHostRequests(db, s.hostUserId, NOW);
    expect(reqs.map((r) => r.id)).toEqual([soon.id, late.id]);
    expect(reqs[0]!).toMatchObject({ propertyTitle: "t", roomName: "r", occupants: 1, totalKrw: 1800000, checkIn: "2027-06-15" });
    expect(reqs[0]!.guestEmail).toContain("@example.com");
    expect(await listHostRequests(db, s.otherHostUserId, NOW)).toEqual([]);
  });

  it("listHostTenants splits current/upcoming/past at the boundary dates", async () => {
    const s = await seed();
    // todayInSeoul(NOW) = 2027-02-01
    // One room per booking: the DB forbids overlapping live bookings on a room.
    const mk = async (ci: string, co: string, status: "CONFIRMED" | "AWAITING_PAYMENT" = "CONFIRMED") => {
      const room = await db.room.create({
        data: { propertyId: s.propertyId, name: "r", type: "PRIVATE", monthlyRentKrw: 600000,
          depositKrw: 1000000, availableFrom: toDbDate("2027-03-01") },
      });
      return db.booking.create({
        data: withSnap(rawBooking(room.id, s.guestIds[0], ci, co, status,
          status === "AWAITING_PAYMENT" ? { paymentDeadline: new Date(NOW.getTime() + 3600_000) } : {})),
      });
    };
    const startsToday = await mk("2027-02-01", "2027-03-15");
    const endsToday = await mk("2026-12-01", "2027-02-01"); // checkOut == today => past
    const endsTomorrow = await mk("2026-12-02", "2027-02-02");
    const startsTomorrow = await mk("2027-02-02", "2027-04-01");
    await mk("2027-05-01", "2027-06-01", "AWAITING_PAYMENT"); // excluded
    const r = await listHostTenants(db, s.hostUserId, NOW);
    expect(r.current.map((b) => b.id).sort()).toEqual([startsToday.id, endsTomorrow.id].sort());
    expect(r.upcoming.map((b) => b.id)).toEqual([startsTomorrow.id]);
    expect(r.past.map((b) => b.id)).toEqual([endsToday.id]);
    expect((await listHostTenants(db, s.otherHostUserId, NOW)).current).toEqual([]);
  });
});
