import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { toDbDate, todayInSeoul } from "@/domain/local-date";
import type { BookingNotificationKind, BookingNotifier } from "@/server/notifications/notifier";

export interface TickResult {
  expiredRequests: number;
  expiredUnpaid: number;
  reminders: number;
  completed: number;
  payoutsDue: number;
}

const BATCH = 200;
const REMINDER_WINDOW_MS = 2 * 3600_000;

/**
 * Periodic sweep. Every write is guarded by the expected current state, so overlapping
 * ticks (or a concurrent user action / payment capture) cannot double-apply a change,
 * and a notification is sent only by the run whose guarded write actually changed the row.
 */
export async function runScheduledTick(
  db: PrismaClient,
  now: Date,
  deps: { notifier: BookingNotifier },
): Promise<TickResult> {
  const notify = async (kind: BookingNotificationKind, bookingId: string) => {
    try {
      await deps.notifier.notify(kind, bookingId);
    } catch (e) {
      console.error(`[scheduler] ${kind} notify failed for ${bookingId}`, e);
    }
  };

  // 1. Host did not respond in time.
  let expiredRequests = 0;
  const staleRequests = await db.booking.findMany({
    where: { status: "REQUESTED", hostResponseDeadline: { lte: now } },
    select: { id: true }, orderBy: { hostResponseDeadline: "asc" }, take: BATCH,
  });
  for (const { id } of staleRequests) {
    const { count } = await db.booking.updateMany({
      where: { id, status: "REQUESTED" },
      data: { status: "EXPIRED_NO_RESPONSE", statusChangedAt: now },
    });
    if (count === 1) {
      expiredRequests++;
      await notify("BOOKING_EXPIRED", id);
    }
  }

  // 2. Guest did not pay in time.
  let expiredUnpaid = 0;
  const unpaid = await db.booking.findMany({
    where: { status: "AWAITING_PAYMENT", paymentDeadline: { lte: now } },
    select: { id: true }, orderBy: { paymentDeadline: "asc" }, take: BATCH,
  });
  for (const { id } of unpaid) {
    const { count } = await db.booking.updateMany({
      where: { id, status: "AWAITING_PAYMENT" },
      data: { status: "EXPIRED_UNPAID", statusChangedAt: now },
    });
    if (count === 1) {
      expiredUnpaid++;
      await notify("BOOKING_EXPIRED", id);
    }
  }

  // 3. Payment deadline within 2h: remind once (claimed atomically before notifying).
  let reminders = 0;
  const soon = await db.booking.findMany({
    where: {
      status: "AWAITING_PAYMENT",
      paymentReminderSentAt: null,
      paymentDeadline: { gt: now, lte: new Date(now.getTime() + REMINDER_WINDOW_MS) },
    },
    select: { id: true }, orderBy: { paymentDeadline: "asc" }, take: BATCH,
  });
  for (const { id } of soon) {
    const { count } = await db.booking.updateMany({
      where: { id, status: "AWAITING_PAYMENT", paymentReminderSentAt: null },
      data: { paymentReminderSentAt: now },
    });
    if (count === 1) {
      reminders++;
      await notify("PAYMENT_REMINDER", id);
    }
  }

  // 4. Stay over: CONFIRMED -> COMPLETED (no notification).
  let completed = 0;
  const finished = await db.booking.findMany({
    where: { status: "CONFIRMED", checkOut: { lte: toDbDate(todayInSeoul(now)) } },
    select: { id: true }, orderBy: { checkOut: "asc" }, take: BATCH,
  });
  for (const { id } of finished) {
    const { count } = await db.booking.updateMany({
      where: { id, status: "CONFIRMED" },
      data: { status: "COMPLETED", statusChangedAt: now },
    });
    completed += count;
  }

  // 5. Payouts that have come due.
  let payoutsDue = 0;
  const duePayouts = await db.payout.findMany({
    where: { status: "SCHEDULED", dueAt: { lte: now } },
    select: { id: true }, orderBy: { dueAt: "asc" }, take: BATCH,
  });
  for (const { id } of duePayouts) {
    const { count } = await db.payout.updateMany({
      where: { id, status: "SCHEDULED" },
      data: { status: "DUE" },
    });
    payoutsDue += count;
  }

  return { expiredRequests, expiredUnpaid, reminders, completed, payoutsDue };
}
