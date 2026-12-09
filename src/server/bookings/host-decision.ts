import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { applyEvent, TransitionError } from "@/domain/booking-state";
import { compareLocalDate, fromDbDate, todayInSeoul } from "@/domain/local-date";
import type { BookingNotifier } from "@/server/notifications/notifier";
import { assertRoomBookable, loadBookingLocked } from "./bookable";
import { BookingError, isExclusionViolation } from "./errors";
import { requestedOverlapWhere } from "./overlap";

type Deps = { notifier: BookingNotifier };

/**
 * Failures of the business checks are returned out of the transaction and rethrown AFTER commit,
 * so the housekeeping writes made before the failing check (EXPIRED_NO_RESPONSE, and the
 * EXPIRED_UNPAID cleanup) are persisted instead of rolled back. DB-level errors (incl. 23P01)
 * abort the transaction as usual; the cleanup is then redone by the next approve.
 * Every row this call moved to an EXPIRED_* status is carried in `expiredIds` so BOOKING_EXPIRED
 * is sent for it (the scheduler selects by current status and would never see these rows).
 */
type Outcome = {
  error?: BookingError | TransitionError;
  approvedId?: string;
  declinedIds: string[];
  expiredIds: string[];
};

/** Internal marker so a 23P01 aborts the transaction (the tx is unusable after a DB error). */
class BookingConflictFromDb extends Error {}

async function runDecision(
  db: PrismaClient,
  hostUserId: string,
  bookingId: string,
  event: "APPROVE" | "DECLINE",
  now: Date,
): Promise<Outcome> {
  return db.$transaction(async (tx): Promise<Outcome> => {
    const out: Outcome = { declinedIds: [], expiredIds: [] };
    try {
      // Property -> Room -> Booking lock order (loadBookingLocked takes the first two).
      const b = await loadBookingLocked(tx, bookingId);
      if (b.room.property.host.userId !== hostUserId) throw new BookingError("FORBIDDEN");

      if (event === "APPROVE") {
        // Plan 1 carry-over: expired AWAITING_PAYMENT rows still occupy the exclusion constraint.
        const stale = await tx.booking.findMany({
          where: { roomId: b.roomId, status: "AWAITING_PAYMENT", paymentDeadline: { lte: now } },
          select: { id: true },
        });
        if (stale.length > 0) {
          const ids = stale.map((r) => r.id);
          await tx.booking.updateMany({
            where: { id: { in: ids }, status: "AWAITING_PAYMENT" },
            data: { status: "EXPIRED_UNPAID", statusChangedAt: now },
          });
          out.expiredIds.push(...ids); // rows are locked via Room, so all of them were moved
        }
      }

      const checkIn = fromDbDate(b.checkIn);
      const checkOut = fromDbDate(b.checkOut);
      let next;
      try {
        next = applyEvent(
          {
            status: b.status,
            hostResponseDeadline: b.hostResponseDeadline,
            paymentDeadline: b.paymentDeadline,
            checkOut,
          },
          event,
          now,
        );
      } catch (e) {
        if (e instanceof TransitionError && e.code === "DEADLINE_PASSED") {
          const res = await tx.booking.updateMany({
            where: { id: b.id, status: "REQUESTED" },
            data: { status: "EXPIRED_NO_RESPONSE", statusChangedAt: now },
          });
          if (res.count === 1) out.expiredIds.push(b.id);
        }
        throw e;
      }

      if (event === "DECLINE") {
        const res = await tx.booking.updateMany({
          where: { id: b.id, status: "REQUESTED" },
          data: { status: next.status, statusChangedAt: now },
        });
        if (res.count !== 1) throw new TransitionError("INVALID_TRANSITION", "booking changed concurrently");
        out.declinedIds.push(b.id);
        return out;
      }

      if (compareLocalDate(checkIn, todayInSeoul(now)) < 0) throw new BookingError("CHECK_IN_TOO_SOON");
      await assertRoomBookable(tx, b.roomId, checkIn, checkOut, now, { excludeBookingId: b.id });

      try {
        const res = await tx.booking.updateMany({
          where: { id: b.id, status: "REQUESTED" },
          data: {
            status: next.status,
            paymentDeadline: next.paymentDeadline,
            statusChangedAt: now,
          },
        });
        if (res.count !== 1) throw new TransitionError("INVALID_TRANSITION", "booking changed concurrently");
      } catch (e) {
        if (isExclusionViolation(e)) throw new BookingConflictFromDb();
        throw e;
      }

      // Auto-decline other still-live requests that overlap the approved stay.
      const overlapping = await tx.booking.findMany({
        where: { roomId: b.roomId, id: { not: b.id }, ...requestedOverlapWhere(b.checkIn, b.checkOut, now) },
        select: { id: true },
      });
      if (overlapping.length > 0) {
        await tx.booking.updateMany({
          where: { id: { in: overlapping.map((o) => o.id) }, status: "REQUESTED" },
          data: { status: "DECLINED", statusChangedAt: now },
        });
      }
      out.approvedId = b.id;
      out.declinedIds = overlapping.map((o) => o.id);
      return out;
    } catch (e) {
      if (e instanceof BookingConflictFromDb) throw new BookingError("BOOKING_CONFLICT");
      if (e instanceof BookingError || e instanceof TransitionError) return { ...out, error: e };
      throw e;
    }
  });
}

async function notifyOutcome(out: Outcome, deps: Deps): Promise<void> {
  for (const id of out.expiredIds) await deps.notifier.notify("BOOKING_EXPIRED", id);
  if (out.approvedId) await deps.notifier.notify("BOOKING_APPROVED", out.approvedId);
  for (const id of out.declinedIds) await deps.notifier.notify("BOOKING_DECLINED", id);
}

export async function approveBooking(
  db: PrismaClient,
  hostUserId: string,
  bookingId: string,
  now: Date,
  deps: Deps,
): Promise<void> {
  const out = await runDecision(db, hostUserId, bookingId, "APPROVE", now);
  await notifyOutcome(out, deps); // expiries are notified even when the call then fails
  if (out.error) throw out.error;
}

export async function declineBooking(
  db: PrismaClient,
  hostUserId: string,
  bookingId: string,
  now: Date,
  deps: Deps,
): Promise<void> {
  const out = await runDecision(db, hostUserId, bookingId, "DECLINE", now);
  await notifyOutcome(out, deps);
  if (out.error) throw out.error;
}
