import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { calculateStay, StayRuleError } from "@/domain/pricing";
import { applyEvent, effectiveStatus, newRequest, TransitionError, type BookingStatus } from "@/domain/booking-state";
import { compareLocalDate, fromDbDate, parseLocalDate, todayInSeoul, toDbDate, type LocalDate } from "@/domain/local-date";
import { resolveCommissionRate } from "@/server/policy/policy";
import type { BookingNotifier } from "@/server/notifications/notifier";
import { assertRoomBookable, loadBookingLocked, lockRoom } from "./bookable";
import { BookingError } from "./errors";
import { pendingOverlapWhere } from "./overlap";

export type BookingRequestInput = {
  roomId: string;
  checkIn: LocalDate;
  checkOut: LocalDate;
  occupants: number;
  termsAccepted: boolean;
};

export async function requestBooking(
  db: PrismaClient,
  guestUserId: string,
  input: BookingRequestInput,
  now: Date,
  deps: { notifier: BookingNotifier },
): Promise<{ id: string }> {
  if (!input.termsAccepted) throw new BookingError("TERMS_NOT_ACCEPTED");
  if (!Number.isInteger(input.occupants) || input.occupants < 1) {
    throw new BookingError("INVALID_OCCUPANTS");
  }
  try {
    parseLocalDate(input.checkIn);
    parseLocalDate(input.checkOut);
  } catch {
    throw new StayRuleError("INVALID_RANGE", "invalid date");
  }

  const created = await db.$transaction(async (tx) => {
    // Lock only the Room (keeps Property -> Room order) so the duplicate check serializes per room.
    await lockRoom(tx, input.roomId);
    const room = await tx.room.findUnique({
      where: { id: input.roomId },
      include: { property: { include: { host: true } } },
    });
    if (!room) throw new BookingError("NOT_FOUND");
    if (room.property.host.userId === guestUserId) throw new BookingError("OWN_LISTING");
    if (input.occupants > room.maxOccupants) throw new BookingError("TOO_MANY_OCCUPANTS");
    if (compareLocalDate(input.checkIn, todayInSeoul(now)) <= 0) {
      throw new BookingError("CHECK_IN_TOO_SOON");
    }
    const price = calculateStay({
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      monthlyRentKrw: room.monthlyRentKrw,
      depositKrw: room.depositKrw,
    }); // StayRuleError propagates

    const start = toDbDate(input.checkIn);
    const end = toDbDate(input.checkOut);
    // Before the bookable check: an own live AWAITING_PAYMENT would otherwise surface as ROOM_UNAVAILABLE.
    const duplicate = await tx.booking.count({
      where: {
        roomId: room.id,
        guestId: guestUserId,
        ...pendingOverlapWhere(start, end, now),
      },
    });
    if (duplicate > 0) throw new BookingError("DUPLICATE_REQUEST");

    await assertRoomBookable(tx, room.id, input.checkIn, input.checkOut, now);

    const commissionRate = await resolveCommissionRate(tx, room.property.hostId);
    const clock = newRequest(now);
    return tx.booking.create({
      data: {
        roomId: room.id,
        guestId: guestUserId,
        checkIn: start,
        checkOut: end,
        occupants: input.occupants,
        status: clock.status,
        hostResponseDeadline: clock.hostResponseDeadline,
        paymentDeadline: clock.paymentDeadline,
        priceSnapshot: JSON.parse(JSON.stringify(price)),
        commissionRate,
        termsAcceptedAt: now,
        statusChangedAt: now,
      },
      select: { id: true },
    });
  });

  await deps.notifier.notify("BOOKING_REQUESTED", created.id);
  return created;
}

const WITHDRAWABLE: BookingStatus[] = ["REQUESTED", "AWAITING_PAYMENT"];

/**
 * Guest withdraws a pre-payment booking. No refund is involved (nothing captured yet).
 * A booking whose deadline has already passed is not cancelled: it is moved to its EXPIRED_*
 * status (committed), BOOKING_EXPIRED is sent, and DEADLINE_PASSED is thrown (as in host-decision).
 */
export async function withdrawBooking(
  db: PrismaClient,
  guestUserId: string,
  bookingId: string,
  now: Date,
  deps: { notifier: BookingNotifier },
): Promise<void> {
  const out = await db.$transaction(async (tx): Promise<{ deadlinePassed: boolean; expired: boolean }> => {
    const b = await loadBookingLocked(tx, bookingId);
    if (b.guestId !== guestUserId) throw new BookingError("FORBIDDEN");
    const clock = {
      status: b.status,
      hostResponseDeadline: b.hostResponseDeadline,
      paymentDeadline: b.paymentDeadline,
      checkOut: fromDbDate(b.checkOut),
    };
    const eff = effectiveStatus(clock, now);
    if (WITHDRAWABLE.includes(b.status) && eff !== b.status) {
      // Lazily expired: persist the expiry instead of cancelling.
      const res = await tx.booking.updateMany({
        where: { id: b.id, status: b.status },
        data: { status: eff, statusChangedAt: now },
      });
      return { deadlinePassed: true, expired: res.count === 1 };
    }
    if (!WITHDRAWABLE.includes(b.status)) {
      throw new TransitionError("INVALID_TRANSITION", `CANCEL not allowed from ${b.status}`);
    }
    const next = applyEvent(clock, "CANCEL", now);
    const res = await tx.booking.updateMany({
      where: { id: b.id, status: b.status },
      data: { status: next.status, statusChangedAt: now },
    });
    if (res.count !== 1) throw new TransitionError("INVALID_TRANSITION", "booking changed concurrently");
    return { deadlinePassed: false, expired: false };
  });
  if (out.expired) await deps.notifier.notify("BOOKING_EXPIRED", bookingId);
  if (out.deadlinePassed) throw new TransitionError("DEADLINE_PASSED");
}
