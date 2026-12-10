import { describe, expect, it } from "vitest";
import { StayRuleError } from "@/domain/pricing";
import { TransitionError } from "@/domain/booking-state";
import { toDbDate } from "@/domain/local-date";
import { createRecordingNotifier } from "@/server/notifications/notifier";
import { requestBooking, withdrawBooking } from "@/server/bookings/request-booking";
import { isExclusionViolation } from "@/server/bookings/errors";
import { db, errorCode } from "./setup";
import { NOW, rawBooking, seedBookable } from "./booking-helpers";

const base = (roomId: string) => ({
  roomId, checkIn: "2027-03-15", checkOut: "2027-05-24", occupants: 2, termsAccepted: true,
});

describe("requestBooking", () => {
  it("creates a REQUESTED booking with price snapshot and deadline, then notifies", async () => {
    const s = await seedBookable();
    const notifier = createRecordingNotifier();
    const { id } = await requestBooking(db, s.guestIds[0], base(s.roomId), NOW, { notifier });
    const b = await db.booking.findUniqueOrThrow({ where: { id } });
    expect(b.status).toBe("REQUESTED");
    expect((b.priceSnapshot as { totalKrw: number }).totalKrw).toBe(2380000);
    expect(b.hostResponseDeadline?.toISOString()).toBe("2027-02-02T00:00:00.000Z");
    expect(b.termsAcceptedAt?.toISOString()).toBe(NOW.toISOString());
    expect(Number(b.commissionRate)).toBeCloseTo(0.1);
    expect(notifier.calls).toEqual([{ kind: "BOOKING_REQUESTED", bookingId: id }]);
  });

  const reject = (name: string, code: string, mut: (s: Awaited<ReturnType<typeof seedBookable>>) => Promise<{ guest?: string; input?: Record<string, unknown> }>) =>
    it(`rejects: ${name}`, async () => {
      const s = await seedBookable();
      const o = await mut(s);
      const notifier = createRecordingNotifier();
      await expect(
        requestBooking(db, o.guest ?? s.guestIds[0], { ...base(s.roomId), ...o.input }, NOW, { notifier }),
      ).rejects.toMatchObject({ code });
      expect(notifier.calls).toEqual([]);
      expect(await db.booking.count({ where: { status: "REQUESTED" } })).toBe(0);
    });

  reject("occupants over capacity", "TOO_MANY_OCCUPANTS", async () => ({ input: { occupants: 3 } }));
  reject("check-in today", "CHECK_IN_TOO_SOON", async () => ({ input: { checkIn: "2027-02-01", checkOut: "2027-03-05" } }));
  reject("host's own listing", "OWN_LISTING", async (s) => ({ guest: s.hostUserId }));
  reject("occupants 0", "INVALID_OCCUPANTS", async () => ({ input: { occupants: 0 } }));
  reject("occupants 1.5", "INVALID_OCCUPANTS", async () => ({ input: { occupants: 1.5 } }));
  reject("impossible date 2027-02-30", "INVALID_RANGE", async () => ({ input: { checkIn: "2027-02-30" } }));
  reject("non-date string", "INVALID_RANGE", async () => ({ input: { checkOut: "abc" } }));
  reject("terms not accepted", "TERMS_NOT_ACCEPTED", async () => ({ input: { termsAccepted: false } }));
  reject("property DRAFT", "NOT_BOOKABLE", async (s) => {
    await db.property.update({ where: { id: s.propertyId }, data: { status: "DRAFT" } });
    return {};
  });
  reject("check-in before availableFrom", "ROOM_UNAVAILABLE", async () => ({ input: { checkIn: "2027-02-20", checkOut: "2027-03-25" } }));
  reject("overlaps a room block", "ROOM_UNAVAILABLE", async (s) => {
    await db.roomBlock.create({
      data: { roomId: s.roomId, startDate: toDbDate("2027-04-01"), endDate: toDbDate("2027-04-10") },
    });
    return {};
  });
  reject("overlaps a live AWAITING_PAYMENT", "ROOM_UNAVAILABLE", async (s) => {
    await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[1], "2027-04-01", "2027-06-01", "AWAITING_PAYMENT",
        { paymentDeadline: new Date(NOW.getTime() + 3600_000) }),
    });
    return {};
  });

  it("rejects a duplicate live request by the same guest", async () => {
    const s = await seedBookable();
    const notifier = createRecordingNotifier();
    await requestBooking(db, s.guestIds[0], base(s.roomId), NOW, { notifier });
    await expect(
      requestBooking(db, s.guestIds[0], { ...base(s.roomId), checkIn: "2027-04-01", checkOut: "2027-06-01" }, NOW, { notifier }),
    ).rejects.toMatchObject({ code: "DUPLICATE_REQUEST" });
    expect(await db.booking.count()).toBe(1);
    // Same period again.
    await expect(
      requestBooking(db, s.guestIds[0], base(s.roomId), NOW, { notifier }),
    ).rejects.toMatchObject({ code: "DUPLICATE_REQUEST" });
    expect(await db.booking.count()).toBe(1);
  });

  it("does not treat an expired earlier request as a duplicate", async () => {
    const s = await seedBookable();
    await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "REQUESTED",
        { hostResponseDeadline: new Date(NOW.getTime() - 1000) }),
    });
    const { id } = await requestBooking(db, s.guestIds[0], base(s.roomId), NOW, { notifier: createRecordingNotifier() });
    expect(id).toBeTruthy();
  });

  it("propagates StayRuleError (STAY_TOO_SHORT)", async () => {
    const s = await seedBookable();
    const p = requestBooking(db, s.guestIds[0], { ...base(s.roomId), checkOut: "2027-04-10" }, NOW, {
      notifier: createRecordingNotifier(),
    });
    await expect(p).rejects.toBeInstanceOf(StayRuleError);
    await expect(p).rejects.toMatchObject({ code: "STAY_TOO_SHORT" });
  });

  it("REQUESTED bookings do not block the calendar: two guests can request the same dates", async () => {
    const s = await seedBookable();
    const notifier = createRecordingNotifier();
    await requestBooking(db, s.guestIds[0], base(s.roomId), NOW, { notifier });
    await requestBooking(db, s.guestIds[1], base(s.roomId), NOW, { notifier });
    expect(await db.booking.count({ where: { status: "REQUESTED" } })).toBe(2);
  });
});

describe("withdrawBooking", () => {
  it("cancels the guest's own REQUESTED booking", async () => {
    const s = await seedBookable();
    const notifier = createRecordingNotifier();
    const { id } = await requestBooking(db, s.guestIds[0], base(s.roomId), NOW, { notifier });
    await withdrawBooking(db, s.guestIds[0], id, NOW, { notifier });
    expect((await db.booking.findUniqueOrThrow({ where: { id } })).status).toBe("CANCELLED");
  });

  it("cancels an AWAITING_PAYMENT booking", async () => {
    const s = await seedBookable();
    const b = await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "AWAITING_PAYMENT",
        { paymentDeadline: new Date(NOW.getTime() + 3600_000) }),
    });
    await withdrawBooking(db, s.guestIds[0], b.id, NOW, { notifier: createRecordingNotifier() });
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("CANCELLED");
  });

  it("rejects withdrawing a CONFIRMED booking with INVALID_TRANSITION", async () => {
    const s = await seedBookable();
    const b = await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "CONFIRMED"),
    });
    const p = withdrawBooking(db, s.guestIds[0], b.id, NOW, { notifier: createRecordingNotifier() });
    await expect(p).rejects.toBeInstanceOf(TransitionError);
    await expect(p).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("CONFIRMED");
  });

  it("past the host response deadline: EXPIRED_NO_RESPONSE (committed), BOOKING_EXPIRED, DEADLINE_PASSED", async () => {
    const s = await seedBookable();
    const b = await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "REQUESTED",
        { hostResponseDeadline: new Date(NOW.getTime() - 1000) }),
    });
    const notifier = createRecordingNotifier();
    const p = withdrawBooking(db, s.guestIds[0], b.id, NOW, { notifier });
    await expect(p).rejects.toBeInstanceOf(TransitionError);
    await expect(p).rejects.toMatchObject({ code: "DEADLINE_PASSED" });
    const after = await db.booking.findUniqueOrThrow({ where: { id: b.id } });
    expect(after.status).toBe("EXPIRED_NO_RESPONSE");
    expect(after.statusChangedAt?.toISOString()).toBe(NOW.toISOString());
    expect(notifier.calls).toEqual([{ kind: "BOOKING_EXPIRED", bookingId: b.id }]);
  });

  it("past the payment deadline: EXPIRED_UNPAID (committed), BOOKING_EXPIRED, DEADLINE_PASSED", async () => {
    const s = await seedBookable();
    const b = await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "AWAITING_PAYMENT",
        { paymentDeadline: new Date(NOW.getTime() - 1000) }),
    });
    const notifier = createRecordingNotifier();
    await expect(withdrawBooking(db, s.guestIds[0], b.id, NOW, { notifier })).rejects.toMatchObject({
      code: "DEADLINE_PASSED",
    });
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("EXPIRED_UNPAID");
    expect(notifier.calls).toEqual([{ kind: "BOOKING_EXPIRED", bookingId: b.id }]);

    // Already expired in the DB: INVALID_TRANSITION, no second notification.
    await expect(withdrawBooking(db, s.guestIds[0], b.id, NOW, { notifier })).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
    expect(notifier.calls).toHaveLength(1);
  });

  it("another guest past the deadline: FORBIDDEN and nothing written", async () => {
    const s = await seedBookable();
    const b = await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "AWAITING_PAYMENT",
        { paymentDeadline: new Date(NOW.getTime() - 1000) }),
    });
    const notifier = createRecordingNotifier();
    await expect(withdrawBooking(db, s.guestIds[1], b.id, NOW, { notifier })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("AWAITING_PAYMENT");
    expect(notifier.calls).toEqual([]);
  });

  it("rejects another guest with FORBIDDEN", async () => {
    const s = await seedBookable();
    const b = await db.booking.create({ data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24") });
    await expect(
      withdrawBooking(db, s.guestIds[1], b.id, NOW, { notifier: createRecordingNotifier() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("isExclusionViolation", () => {
  it("recognises a real booking_no_overlap violation surfaced by Prisma", async () => {
    const s = await seedBookable();
    await db.booking.create({ data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "CONFIRMED") });
    const err = await db.booking
      .create({ data: rawBooking(s.roomId, s.guestIds[1], "2027-04-01", "2027-06-01", "CONFIRMED") })
      .catch((e) => e);
    expect(errorCode(err)).toBe("23P01");
    expect(isExclusionViolation(err)).toBe(true);
    expect(isExclusionViolation(new Error("x"))).toBe(false);
    expect(isExclusionViolation(undefined)).toBe(false);
  });
});
