import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { applyEvent, TransitionError } from "@/domain/booking-state";
import { compareLocalDate, fromDbDate, todayInSeoul } from "@/domain/local-date";
import type { BookingNotifier } from "@/server/notifications/notifier";
import { assertRoomBookable, loadBookingLocked } from "./bookable";
import { BookingError, isExclusionViolation } from "./errors";

type Deps = { notifier: BookingNotifier };

/**
 * Failures of the business checks are returned out of the transaction and rethrown AFTER commit,
 * so the housekeeping writes made before the failing check (EXPIRED_NO_RESPONSE, and the
 * EXPIRED_UNPAID cleanup) are persisted instead of rolled back. DB-level errors (incl. 23P01)
 * abort the transaction as usual; the cleanup is then redone by the next approve.
 */
type Outcome = { error?: BookingError | TransitionError; approvedId?: string; declinedIds: string[] };

async function runDecision(
  db: PrismaClient,
  hostUserId: string,
  bookingId: string,
  event: "APPROVE" | "DECLINE",
  now: Date,
): Promise<Outcome> {
  return db.$transaction(async (tx): Promise<Outcome> => {
    const out: Outcome = { declinedIds: [] };
    try {
      // Property -> Room -> Booking lock order (loadBookingLocked takes the first two).
      const b = await loadBookingLocked(tx, bookingId);
      if (b.room.property.host.userId !== hostUserId) throw new BookingError("FORBIDDEN");

      if (event === "APPROVE") {
        // Plan 1 carry-over: expired AWAITING_PAYMENT rows still occupy the exclusion constraint.
        await tx.booking.updateMany({
          where: { roomId: b.roomId, status: "AWAITING_PAYMENT", paymentDeadline: { lte: now } },
          data: { status: "EXPIRED_UNPAID", statusChangedAt: now },
        });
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
          await tx.booking.update({
            where: { id: b.id },
            data: { status: "EXPIRED_NO_RESPONSE", statusChangedAt: now },
          });
        }
        throw e;
      }

      if (event === "DECLINE") {
        await tx.booking.update({
          where: { id: b.id },
          data: { status: next.status, statusChangedAt: now },
        });
        out.declinedIds.push(b.id);
        return out;
      }

      if (compareLocalDate(checkIn, todayInSeoul(now)) < 0) throw new BookingError("CHECK_IN_TOO_SOON");
      await assertRoomBookable(tx, b.roomId, checkIn, checkOut, now, { excludeBookingId: b.id });

      try {
        await tx.booking.update({
          where: { id: b.id },
          data: {
            status: next.status,
            paymentDeadline: next.paymentDeadline,
            statusChangedAt: now,
          },
        });
      } catch (e) {
        if (isExclusionViolation(e)) throw new BookingConflictFromDb();
        throw e;
      }

      // Auto-decline other still-live requests that overlap the approved stay.
      const overlapping = await tx.booking.findMany({
        where: {
          roomId: b.roomId,
          id: { not: b.id },
          status: "REQUESTED",
          checkIn: { lt: b.checkOut },
          checkOut: { gt: b.checkIn },
          OR: [{ hostResponseDeadline: null }, { hostResponseDeadline: { gt: now } }],
        },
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

/** Internal marker so a 23P01 aborts the transaction (the tx is unusable after a DB error). */
class BookingConflictFromDb extends Error {}

export async function approveBooking(
  db: PrismaClient,
  hostUserId: string,
  bookingId: string,
  now: Date,
  deps: Deps,
): Promise<void> {
  const out = await runDecision(db, hostUserId, bookingId, "APPROVE", now);
  if (out.error) throw out.error;
  if (out.approvedId) await deps.notifier.notify("BOOKING_APPROVED", out.approvedId);
  for (const id of out.declinedIds) await deps.notifier.notify("BOOKING_DECLINED", id);
}

export async function declineBooking(
  db: PrismaClient,
  hostUserId: string,
  bookingId: string,
  now: Date,
  deps: Deps,
): Promise<void> {
  const out = await runDecision(db, hostUserId, bookingId, "DECLINE", now);
  if (out.error) throw out.error;
  for (const id of out.declinedIds) await deps.notifier.notify("BOOKING_DECLINED", id);
}
