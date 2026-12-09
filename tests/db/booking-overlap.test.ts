import { describe, expect, it } from "vitest";
import { createPrismaClient } from "@/server/db";
import { fromDbDate, toDbDate } from "@/domain/local-date";
import { bookingData as b, db, errorCode, seedRoom } from "./setup";

describe("booking overlap exclusion constraint", () => {
  it("rejects overlapping CONFIRMED bookings on the same room (23P01)", async () => {
    const { roomId, guestId } = await seedRoom();
    await db.booking.create({ data: b(roomId, guestId, "2027-03-15", "2027-05-15") });
    const err = await db.booking
      .create({ data: b(roomId, guestId, "2027-04-01", "2027-06-01") })
      .catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(errorCode(err)).toBe("23P01");
  });

  it("allows many overlapping REQUESTED bookings", async () => {
    const { roomId, guestId } = await seedRoom();
    for (let i = 0; i < 3; i++) {
      await db.booking.create({
        data: b(roomId, guestId, "2027-03-15", "2027-04-15", "REQUESTED"),
      });
    }
    expect(await db.booking.count()).toBe(3);
  });

  it("allows back-to-back CONFIRMED bookings (half-open ranges)", async () => {
    const { roomId, guestId } = await seedRoom();
    await db.booking.create({ data: b(roomId, guestId, "2027-03-15", "2027-04-15") });
    await db.booking.create({ data: b(roomId, guestId, "2027-04-15", "2027-05-15") });
    expect(await db.booking.count()).toBe(2);
  });

  it("allows overlap when one booking is CANCELLED", async () => {
    const { roomId, guestId } = await seedRoom();
    await db.booking.create({
      data: b(roomId, guestId, "2027-03-15", "2027-04-15", "CANCELLED"),
    });
    await db.booking.create({ data: b(roomId, guestId, "2027-03-20", "2027-04-20") });
    expect(await db.booking.count()).toBe(2);
  });

  it("allows overlapping dates on different rooms", async () => {
    const a = await seedRoom();
    const c = await seedRoom();
    await db.booking.create({ data: b(a.roomId, a.guestId, "2027-03-15", "2027-04-15") });
    await db.booking.create({ data: b(c.roomId, c.guestId, "2027-03-15", "2027-04-15") });
    expect(await db.booking.count()).toBe(2);
  });

  it("rejects checkOut <= checkIn (23514)", async () => {
    const { roomId, guestId } = await seedRoom();
    const err = await db.booking
      .create({ data: b(roomId, guestId, "2027-03-15", "2027-03-15", "REQUESTED") })
      .catch((e) => e);
    expect(errorCode(err)).toBe("23514");
  });

  it("concurrent approval of two overlapping requests: exactly one wins", async () => {
    const { roomId, guestId } = await seedRoom();
    const first = await db.booking.create({
      data: b(roomId, guestId, "2027-03-15", "2027-05-15", "REQUESTED"),
    });
    const second = await db.booking.create({
      data: b(roomId, guestId, "2027-04-01", "2027-06-01", "REQUESTED"),
    });
    // Separate clients => separate connection pools => truly concurrent transactions.
    const c1 = createPrismaClient(process.env.TEST_DATABASE_URL!);
    const c2 = createPrismaClient(process.env.TEST_DATABASE_URL!);
    try {
      const results = await Promise.allSettled([
        c1.booking.update({ where: { id: first.id }, data: { status: "AWAITING_PAYMENT" } }),
        c2.booking.update({ where: { id: second.id }, data: { status: "AWAITING_PAYMENT" } }),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected");
      // 23P01 (exclusion violation) or 40P01 (deadlock detected between the two
      // concurrent index-entry waits); either way Postgres aborts exactly one.
      expect(["23P01", "40P01"]).toContain(
        errorCode((rejected as PromiseRejectedResult).reason),
      );
      expect(await db.booking.count({ where: { status: "AWAITING_PAYMENT" } })).toBe(1);
    } finally {
      await Promise.all([c1.$disconnect(), c2.$disconnect()]);
    }
  });
});

describe("@db.Date conversion helpers", () => {
  it("round-trips a LocalDate through a Booking date column", async () => {
    const { roomId, guestId } = await seedRoom();
    const created = await db.booking.create({
      data: {
        ...b(roomId, guestId, "2027-03-15", "2027-04-15"),
        checkIn: toDbDate("2027-03-15"),
        checkOut: toDbDate("2027-04-15"),
      },
    });
    const row = await db.booking.findUniqueOrThrow({ where: { id: created.id } });
    expect(fromDbDate(row.checkIn)).toBe("2027-03-15");
    expect(fromDbDate(row.checkOut)).toBe("2027-04-15");
  });
});
