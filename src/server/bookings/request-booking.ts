import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { calculateStay } from "@/domain/pricing";
import { applyEvent, newRequest, TransitionError, type BookingStatus } from "@/domain/booking-state";
import { compareLocalDate, fromDbDate, todayInSeoul, toDbDate, type LocalDate } from "@/domain/local-date";
import { resolveCommissionRate } from "@/server/policy/policy";
import type { BookingNotifier } from "@/server/notifications/notifier";
import { assertRoomBookable, loadBookingLocked, lockRoom } from "./bookable";
import { BookingError } from "./errors";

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
    throw new RangeError("occupants must be a positive integer");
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
        checkIn: { lt: end },
        checkOut: { gt: start },
        OR: [
          { status: "REQUESTED", OR: [{ hostResponseDeadline: null }, { hostResponseDeadline: { gt: now } }] },
          { status: "AWAITING_PAYMENT", OR: [{ paymentDeadline: null }, { paymentDeadline: { gt: now } }] },
        ],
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

/** Guest withdraws a pre-payment booking. No refund is involved (nothing captured yet). */
export async function withdrawBooking(
  db: PrismaClient,
  guestUserId: string,
  bookingId: string,
  now: Date,
  deps: { notifier: BookingNotifier },
): Promise<void> {
  void deps; // no notification kind exists for withdrawals
  await db.$transaction(async (tx) => {
    const b = await loadBookingLocked(tx, bookingId);
    if (b.guestId !== guestUserId) throw new BookingError("FORBIDDEN");
    if (!WITHDRAWABLE.includes(b.status)) {
      throw new TransitionError("INVALID_TRANSITION", `CANCEL not allowed from ${b.status}`);
    }
    const next = applyEvent(
      {
        status: b.status,
        hostResponseDeadline: b.hostResponseDeadline,
        paymentDeadline: b.paymentDeadline,
        checkOut: fromDbDate(b.checkOut),
      },
      "CANCEL",
      now,
    );
    await tx.booking.update({
      where: { id: b.id },
      data: { status: next.status, statusChangedAt: now },
    });
  });
}
