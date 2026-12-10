import { describe, expect, it } from "vitest";
import { TransitionError } from "@/domain/booking-state";
import { createRecordingNotifier } from "@/server/notifications/notifier";
import { approveBooking, declineBooking } from "@/server/bookings/host-decision";
import { db } from "./setup";
import { NOW, rawBooking, seedBookable } from "./booking-helpers";

const status = async (id: string) => (await db.booking.findUniqueOrThrow({ where: { id } })).status;

describe("approveBooking", () => {
  it("approves A, auto-declines overlapping B, leaves non-overlapping C", async () => {
    const s = await seedBookable();
    const [g0, g1, g2] = s.guestIds;
    const A = await db.booking.create({ data: rawBooking(s.roomId, g0, "2027-03-15", "2027-05-24") });
    const B = await db.booking.create({ data: rawBooking(s.roomId, g1, "2027-04-15", "2027-06-15") });
    const C = await db.booking.create({ data: rawBooking(s.roomId, g2, "2027-06-01", "2027-07-01") });
    const notifier = createRecordingNotifier();
    await approveBooking(db, s.hostUserId, A.id, NOW, { notifier });
    const a = await db.booking.findUniqueOrThrow({ where: { id: A.id } });
    expect(a.status).toBe("AWAITING_PAYMENT");
    expect(a.paymentDeadline?.toISOString()).toBe("2027-02-02T00:00:00.000Z");
    expect(await status(B.id)).toBe("DECLINED");
    expect(await status(C.id)).toBe("REQUESTED");
    expect(notifier.calls).toEqual([
      { kind: "BOOKING_APPROVED", bookingId: A.id },
      { kind: "BOOKING_DECLINED", bookingId: B.id },
    ]);
  });

  it("rejects a host who does not own the room", async () => {
    const s = await seedBookable();
    const A = await db.booking.create({ data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24") });
    const notifier = createRecordingNotifier();
    await expect(approveBooking(db, s.otherHostUserId, A.id, NOW, { notifier })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(await status(A.id)).toBe("REQUESTED");
    expect(notifier.calls).toEqual([]);
  });

  it("past the response deadline: throws DEADLINE_PASSED and persists EXPIRED_NO_RESPONSE", async () => {
    const s = await seedBookable();
    const A = await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "REQUESTED",
        { hostResponseDeadline: new Date(NOW.getTime() - 1000) }),
    });
    const notifier = createRecordingNotifier();
    const p = approveBooking(db, s.hostUserId, A.id, NOW, { notifier });
    await expect(p).rejects.toBeInstanceOf(TransitionError);
    await expect(p).rejects.toMatchObject({ code: "DEADLINE_PASSED" });
    expect(await status(A.id)).toBe("EXPIRED_NO_RESPONSE");
    expect(notifier.calls).toEqual([{ kind: "BOOKING_EXPIRED", bookingId: A.id }]);
  });

  it("cleans up an expired AWAITING_PAYMENT row and still approves; cleanup survives a later failure", async () => {
    const s = await seedBookable();
    const Z = await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[1], "2027-03-15", "2027-05-24", "AWAITING_PAYMENT",
        { paymentDeadline: new Date(NOW.getTime() - 3600_000) }),
    });
    const A = await db.booking.create({ data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24") });
    const n1 = createRecordingNotifier();
    await approveBooking(db, s.hostUserId, A.id, NOW, { notifier: n1 });
    expect(n1.calls).toEqual([
      { kind: "BOOKING_EXPIRED", bookingId: Z.id },
      { kind: "BOOKING_APPROVED", bookingId: A.id },
    ]);
    expect(await status(Z.id)).toBe("EXPIRED_UNPAID");
    expect(await status(A.id)).toBe("AWAITING_PAYMENT");

    // Cleanup is persisted even when the approve itself then fails a business check.
    const Z2 = await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[1], "2027-08-01", "2027-09-01", "AWAITING_PAYMENT",
        { paymentDeadline: new Date(NOW.getTime() - 1000) }),
    });
    const D = await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[2], "2027-08-01", "2027-09-01", "REQUESTED",
        { hostResponseDeadline: new Date(NOW.getTime() - 1000) }),
    });
    const n2 = createRecordingNotifier();
    await expect(approveBooking(db, s.hostUserId, D.id, NOW, { notifier: n2 })).rejects.toMatchObject({
      code: "DEADLINE_PASSED",
    });
    expect(await status(Z2.id)).toBe("EXPIRED_UNPAID");
    expect(n2.calls).toEqual([
      { kind: "BOOKING_EXPIRED", bookingId: Z2.id },
      { kind: "BOOKING_EXPIRED", bookingId: D.id },
    ]);
  });

  it("app check path: overlapping live AWAITING_PAYMENT (future deadline) -> ROOM_UNAVAILABLE", async () => {
    const s = await seedBookable();
    await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[1], "2027-04-01", "2027-06-01", "AWAITING_PAYMENT",
        { paymentDeadline: new Date(NOW.getTime() + 3600_000) }),
    });
    const A = await db.booking.create({ data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24") });
    const notifier = createRecordingNotifier();
    await expect(approveBooking(db, s.hostUserId, A.id, NOW, { notifier })).rejects.toMatchObject({
      code: "ROOM_UNAVAILABLE",
    });
    expect(await status(A.id)).toBe("REQUESTED");
    expect(notifier.calls).toEqual([]);
  });

  it("rejects approving a check-in in the past with CHECK_IN_TOO_SOON", async () => {
    const s = await seedBookable();
    const A = await db.booking.create({ data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24") });
    const later = new Date("2027-03-16T00:00:00Z");
    await db.booking.update({
      where: { id: A.id },
      data: { hostResponseDeadline: new Date("2027-03-17T00:00:00Z") },
    });
    await expect(
      approveBooking(db, s.hostUserId, A.id, later, { notifier: createRecordingNotifier() }),
    ).rejects.toMatchObject({ code: "CHECK_IN_TOO_SOON" });
  });

  it("concurrent approval of two overlapping requests: exactly one wins, DB end state is consistent", async () => {
    const s = await seedBookable();
    const X = await db.booking.create({ data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24") });
    const Y = await db.booking.create({ data: rawBooking(s.roomId, s.guestIds[1], "2027-04-15", "2027-06-15") });
    const notifier = createRecordingNotifier();
    const results = await Promise.allSettled([
      approveBooking(db, s.hostUserId, X.id, NOW, { notifier }),
      approveBooking(db, s.hostUserId, Y.id, NOW, { notifier }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    const reason = rejected.reason as { code?: string };
    expect(["BOOKING_CONFLICT", "INVALID_TRANSITION"]).toContain(reason.code);
    const rows = await db.booking.findMany({ where: { roomId: s.roomId } });
    expect(rows.filter((r) => r.status === "AWAITING_PAYMENT")).toHaveLength(1);
    expect(rows.filter((r) => r.status === "DECLINED")).toHaveLength(1);
  });
});

describe("declineBooking", () => {
  it("declines and notifies; rejects other hosts", async () => {
    const s = await seedBookable();
    const A = await db.booking.create({ data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24") });
    const notifier = createRecordingNotifier();
    await expect(declineBooking(db, s.otherHostUserId, A.id, NOW, { notifier })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await declineBooking(db, s.hostUserId, A.id, NOW, { notifier });
    expect(await status(A.id)).toBe("DECLINED");
    expect(notifier.calls).toEqual([{ kind: "BOOKING_DECLINED", bookingId: A.id }]);
  });

  it("past the response deadline: persists EXPIRED_NO_RESPONSE, notifies BOOKING_EXPIRED, throws", async () => {
    const s = await seedBookable();
    const A = await db.booking.create({
      data: rawBooking(s.roomId, s.guestIds[0], "2027-03-15", "2027-05-24", "REQUESTED",
        { hostResponseDeadline: new Date(NOW.getTime() - 1000) }),
    });
    const notifier = createRecordingNotifier();
    await expect(declineBooking(db, s.hostUserId, A.id, NOW, { notifier })).rejects.toMatchObject({
      code: "DEADLINE_PASSED",
    });
    expect(await status(A.id)).toBe("EXPIRED_NO_RESPONSE");
    expect(notifier.calls).toEqual([{ kind: "BOOKING_EXPIRED", bookingId: A.id }]);
  });
});
