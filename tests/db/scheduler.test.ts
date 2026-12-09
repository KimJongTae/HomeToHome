import { describe, expect, it } from "vitest";
import { toDbDate, todayInSeoul, addDays } from "@/domain/local-date";
import { createRecordingNotifier } from "@/server/notifications/notifier";
import { runScheduledTick } from "@/server/scheduler/tick";
import { NOW, rawBooking, seedBookable } from "./booking-helpers";
import { db } from "./setup";

const H = 3600_000;
const at = (ms: number) => new Date(NOW.getTime() + ms);

async function mk(
  s: Awaited<ReturnType<typeof seedBookable>>, i: number, checkIn: string, checkOut: string,
  status: "REQUESTED" | "AWAITING_PAYMENT" | "CONFIRMED",
  extra: Parameters<typeof rawBooking>[5] & { paymentReminderSentAt?: Date } = {},
) {
  const { paymentReminderSentAt, ...rest } = extra;
  return db.booking.create({
    data: { ...rawBooking(s.roomId, s.guestIds[i % 3]!, checkIn, checkOut, status, rest), paymentReminderSentAt },
  });
}

const statusOf = async (id: string) => (await db.booking.findUniqueOrThrow({ where: { id } })).status;

describe("runScheduledTick", () => {
  it("sweeps all five categories once and is idempotent", async () => {
    const s = await seedBookable();
    const req = await mk(s, 0, "2027-03-01", "2027-04-01", "REQUESTED", { hostResponseDeadline: at(-H) });
    const unpaid = await mk(s, 1, "2027-04-01", "2027-05-01", "AWAITING_PAYMENT", { paymentDeadline: at(-H) });
    const soon = await mk(s, 2, "2027-05-01", "2027-06-01", "AWAITING_PAYMENT", { paymentDeadline: at(H) });
    const done = await mk(s, 0, "2027-01-01", todayInSeoul(NOW), "CONFIRMED");
    const hostProfile = await db.hostProfile.findFirstOrThrow({ where: { userId: s.hostUserId } });
    const payout = await db.payout.create({
      data: {
        hostId: hostProfile.id, bookingId: done.id, dueAt: at(-H),
        periodStart: toDbDate("2027-01-01"), periodEnd: toDbDate("2027-02-01"),
        rentKrw: 1, commissionKrw: 0, payoutKrw: 1,
      },
    });
    await db.payout.create({
      data: {
        hostId: hostProfile.id, bookingId: done.id, dueAt: at(H),
        periodStart: toDbDate("2027-02-01"), periodEnd: toDbDate("2027-03-01"),
        rentKrw: 1, commissionKrw: 0, payoutKrw: 1,
      },
    });

    const notifier = createRecordingNotifier();
    const r = await runScheduledTick(db, NOW, { notifier });
    expect(r).toEqual({ expiredRequests: 1, expiredUnpaid: 1, reminders: 1, completed: 1, payoutsDue: 1 });
    expect(await statusOf(req.id)).toBe("EXPIRED_NO_RESPONSE");
    expect(await statusOf(unpaid.id)).toBe("EXPIRED_UNPAID");
    expect(await statusOf(soon.id)).toBe("AWAITING_PAYMENT");
    expect(await statusOf(done.id)).toBe("COMPLETED");
    expect((await db.payout.findUniqueOrThrow({ where: { id: payout.id } })).status).toBe("DUE");
    expect(await db.payout.count({ where: { status: "SCHEDULED" } })).toBe(1);
    expect(notifier.calls).toHaveLength(3);
    expect(notifier.calls).toEqual(expect.arrayContaining([
      { kind: "BOOKING_EXPIRED", bookingId: req.id },
      { kind: "BOOKING_EXPIRED", bookingId: unpaid.id },
      { kind: "PAYMENT_REMINDER", bookingId: soon.id },
    ]));

    const r2 = await runScheduledTick(db, NOW, { notifier });
    expect(r2).toEqual({ expiredRequests: 0, expiredUnpaid: 0, reminders: 0, completed: 0, payoutsDue: 0 });
    expect(notifier.calls).toHaveLength(3);
  });

  it("two concurrent ticks notify once", async () => {
    const s = await seedBookable();
    await mk(s, 0, "2027-03-01", "2027-04-01", "REQUESTED", { hostResponseDeadline: at(-H) });
    await mk(s, 1, "2027-05-01", "2027-06-01", "AWAITING_PAYMENT", { paymentDeadline: at(H) });
    const notifier = createRecordingNotifier();
    await Promise.all([runScheduledTick(db, NOW, { notifier }), runScheduledTick(db, NOW, { notifier })]);
    expect(notifier.calls).toHaveLength(2);
  });

  it("payment reminder window boundaries", async () => {
    const s = await seedBookable();
    const far = await mk(s, 0, "2027-03-01", "2027-04-01", "AWAITING_PAYMENT", { paymentDeadline: at(3 * H) });
    const near = await mk(s, 1, "2027-04-01", "2027-05-01", "AWAITING_PAYMENT", { paymentDeadline: at(2 * H - 60_000) });
    const already = await mk(s, 2, "2027-05-01", "2027-06-01", "AWAITING_PAYMENT", {
      paymentDeadline: at(H), paymentReminderSentAt: at(-H),
    });
    const notifier = createRecordingNotifier();
    const r = await runScheduledTick(db, NOW, { notifier });
    expect(r.reminders).toBe(1);
    expect(notifier.calls).toEqual([{ kind: "PAYMENT_REMINDER", bookingId: near.id }]);
    expect((await db.booking.findUniqueOrThrow({ where: { id: near.id } })).paymentReminderSentAt).toEqual(NOW);
    expect((await db.booking.findUniqueOrThrow({ where: { id: far.id } })).paymentReminderSentAt).toBeNull();
    expect((await db.booking.findUniqueOrThrow({ where: { id: already.id } })).paymentReminderSentAt).toEqual(at(-H));
  });

  it("completion boundary: checkOut today completes, tomorrow does not", async () => {
    const s = await seedBookable();
    const today = todayInSeoul(NOW);
    const a = await mk(s, 0, "2027-01-01", today, "CONFIRMED");
    const b = await mk(s, 1, today, addDays(today, 1), "CONFIRMED");
    const notifier = createRecordingNotifier();
    const r = await runScheduledTick(db, NOW, { notifier });
    expect(r.completed).toBe(1);
    expect(await statusOf(a.id)).toBe("COMPLETED");
    expect(await statusOf(b.id)).toBe("CONFIRMED");
    expect(notifier.calls).toHaveLength(0);
  });
});
