import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { applyEvent, effectiveStatus, TransitionError, type BookingClock } from "@/domain/booking-state";
import { fromDbDate, toDbDate } from "@/domain/local-date";
import { buildPayoutSchedule } from "@/domain/payout-schedule";
import type { PriceBreakdown } from "@/domain/pricing";
import { BookingError, isExclusionViolation } from "@/server/bookings/errors";
import type { BookingNotifier } from "@/server/notifications/notifier";
import { centsToUsdString, krwToUsdCents, type FxSource } from "./fx";
import { PayPalError } from "./paypal-provider";
import type { PaymentProvider } from "./provider";

export type PaymentDeps = { provider: PaymentProvider; fx: FxSource; notifier: BookingNotifier };

export type SettleInput = {
  orderId: string;
  captureId: string;
  currency: string | null;
  value: string | null;
  raw: unknown;
};

export type SettleResult = "CONFIRMED" | "ALREADY_CONFIRMED" | "REFUNDED" | "REJECTED";
/** EXPIRED: the booking was no longer payable (deadline passed, withdrawn...); nothing was captured. */
export type CaptureOutcome = SettleResult | "NOT_COMPLETED" | "EXPIRED";

/**
 * Payment.status values: CREATED -> CAPTURED -> (REFUNDED), or CREATED -> FAILED
 * (amount/currency mismatch, or the provider order could not be created).
 * Refund.status: PROCESSING (written before the provider call), FAILED, or the provider's status.
 */
const CAPTURE_COMPLETED_EVENT = "PAYMENT.CAPTURE.COMPLETED";
/** An unprocessed WebhookEvent older than this is treated as abandoned and reprocessed. */
export const WEBHOOK_STALE_MS = 5 * 60_000;

function clockOf(b: {
  status: BookingClock["status"];
  hostResponseDeadline: Date | null;
  paymentDeadline: Date | null;
  checkOut: Date;
}): BookingClock {
  return {
    status: b.status,
    hostResponseDeadline: b.hostResponseDeadline,
    paymentDeadline: b.paymentDeadline,
    checkOut: fromDbDate(b.checkOut),
  };
}

/** "1700.00" -> 170000; null for anything that is not a plain non-negative 2-decimal amount. */
function usdToCents(v: string | null | undefined): number | null {
  if (typeof v !== "string" || !/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const [i, f = ""] = v.split(".");
  return Number(i) * 100 + Number(f.padEnd(2, "0"));
}

function toJson(raw: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(raw ?? {})) as Prisma.InputJsonValue;
}

// ---------------------------------------------------------------------------------------------
// Order creation
// ---------------------------------------------------------------------------------------------

export async function createPaymentOrder(
  db: PrismaClient,
  guestUserId: string,
  bookingId: string,
  now: Date,
  deps: PaymentDeps,
): Promise<{ orderId: string; usdValue: string; krwPerUsd: number }> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    include: {
      payments: {
        where: { status: "CREATED", provider: deps.provider.name, providerOrderId: { not: null } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!booking) throw new BookingError("NOT_FOUND");
  if (booking.guestId !== guestUserId) throw new BookingError("FORBIDDEN");
  const eff = effectiveStatus(clockOf(booking), now);
  if (eff !== "AWAITING_PAYMENT") {
    if (eff === "EXPIRED_UNPAID") throw new TransitionError("DEADLINE_PASSED");
    throw new TransitionError("INVALID_TRANSITION", `cannot pay a ${eff} booking`);
  }

  const totalKrw = (booking.priceSnapshot as unknown as PriceBreakdown).totalKrw;
  if (!Number.isInteger(totalKrw) || totalKrw <= 0) throw new Error(`booking ${bookingId} has no valid totalKrw`);
  const krwPerUsd = await deps.fx.krwPerUsd();
  const cents = krwToUsdCents(totalKrw, krwPerUsd);
  const usdValue = centsToUsdString(cents);

  const reusable = booking.payments.find(
    (p) => p.amountUsd !== null && usdToCents(p.amountUsd.toFixed(2)) === cents,
  );
  if (reusable?.providerOrderId) return { orderId: reusable.providerOrderId, usdValue, krwPerUsd };

  const payment = await db.payment.create({
    data: {
      bookingId,
      provider: deps.provider.name,
      status: "CREATED",
      amountKrw: totalKrw,
      amountUsd: usdValue,
      fxRate: krwPerUsd,
    },
  });
  let orderId: string;
  try {
    ({ orderId } = await deps.provider.createOrder({ paymentId: payment.id, bookingId, usdValue }));
  } catch (e) {
    await db.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
    throw e;
  }
  await db.payment.update({ where: { id: payment.id }, data: { providerOrderId: orderId } });
  return { orderId, usdValue, krwPerUsd };
}

// ---------------------------------------------------------------------------------------------
// Capture (client path)
// ---------------------------------------------------------------------------------------------

export async function capturePaymentOrder(
  db: PrismaClient,
  guestUserId: string,
  orderId: string,
  now: Date,
  deps: PaymentDeps,
): Promise<{ outcome: CaptureOutcome }> {
  const payment = await db.payment.findUnique({
    where: { providerOrderId: orderId },
    include: {
      booking: {
        select: { guestId: true, status: true, hostResponseDeadline: true, paymentDeadline: true, checkOut: true },
      },
      refunds: { where: { reason: "LATE_PAYMENT" }, select: { id: true } },
    },
  });
  if (!payment) throw new BookingError("NOT_FOUND");
  if (payment.booking.guestId !== guestUserId) throw new BookingError("FORBIDDEN");

  // Already settled: never call the provider again. A pending auto refund is finished by the webhook.
  if (payment.status === "REFUNDED") return { outcome: "REFUNDED" };
  if (payment.status === "CAPTURED") {
    return { outcome: payment.refunds.length > 0 ? "REFUNDED" : "ALREADY_CONFIRMED" };
  }
  if (payment.status === "FAILED") return { outcome: "REJECTED" };

  // Do not take money for a booking that can no longer be confirmed (the PayPal window stayed open
  // past the deadline, or the guest withdrew): the capture would only be refunded, minus fees.
  // A capture that still completes on PayPal's side is refunded via the webhook (settleCapture).
  if (effectiveStatus(clockOf(payment.booking), now) !== "AWAITING_PAYMENT") return { outcome: "EXPIRED" };

  let result;
  try {
    result = await deps.provider.captureOrder({ orderId, paymentId: payment.id });
  } catch (e) {
    // PayPal reports declines (INSTRUMENT_DECLINED, PAYER_ACTION_REQUIRED, ...) as HTTP 422:
    // nothing was captured, the payer may retry.
    if (e instanceof PayPalError && e.httpStatus === 422) return { outcome: "NOT_COMPLETED" };
    throw e;
  }
  if (result.status !== "COMPLETED" || !result.captureId) return { outcome: "NOT_COMPLETED" };

  const outcome = await settleCapture(
    db,
    { orderId, captureId: result.captureId, currency: result.currency, value: result.value, raw: result.raw },
    now,
    deps,
  );
  return { outcome };
}

// ---------------------------------------------------------------------------------------------
// Settlement (shared by the client capture and the webhook)
// ---------------------------------------------------------------------------------------------

type TxOutcome =
  | { kind: "done"; result: SettleResult; bookingId: string; notifyConfirmed: boolean }
  | {
      kind: "refund";
      bookingId: string;
      paymentId: string;
      refundId: string;
      captureId: string;
      usdValue: string;
      /** True only when this tx moved the booking AWAITING_PAYMENT -> EXPIRED_UNPAID. */
      expired: boolean;
    };

/** The CONFIRMED write hit booking_no_overlap (23P01); the tx is aborted and redone as a refund. */
class ConfirmConflict extends Error {}

function settleTx(db: PrismaClient, input: SettleInput, now: Date, forceRefund: boolean): Promise<TxOutcome> {
  return db.$transaction(async (tx): Promise<TxOutcome> => {
    const head = await tx.payment.findUnique({
      where: { providerOrderId: input.orderId },
      select: { bookingId: true },
    });
    if (!head) throw new BookingError("NOT_FOUND");
    // Serializes every settlement of this booking (client capture vs webhook, duplicate deliveries).
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${head.bookingId} FOR UPDATE`;

    const payment = await tx.payment.findUniqueOrThrow({
      where: { providerOrderId: input.orderId },
      include: { refunds: { where: { reason: "LATE_PAYMENT" }, orderBy: { createdAt: "asc" } } },
    });
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: payment.bookingId },
      include: { room: { include: { property: { select: { hostId: true } } } } },
    });
    const done = (result: SettleResult, notifyConfirmed = false): TxOutcome => ({
      kind: "done", result, bookingId: booking.id, notifyConfirmed,
    });

    if (payment.status === "REFUNDED") return done("REFUNDED");
    if (payment.status === "FAILED") return done("REJECTED");
    if (payment.status === "CAPTURED") {
      const pending = payment.refunds[0];
      if (!pending) return done("ALREADY_CONFIRMED");
      // An auto refund was started but not finished (provider call failed or crashed): retry it.
      return {
        kind: "refund",
        bookingId: booking.id,
        paymentId: payment.id,
        refundId: pending.id,
        captureId: payment.providerCaptureId ?? input.captureId,
        usdValue: payment.amountUsd!.toFixed(2),
        expired: false,
      };
    }

    // payment.status === "CREATED"
    const expectedCents = payment.amountUsd === null ? null : usdToCents(payment.amountUsd.toFixed(2));
    const gotCents = usdToCents(input.value);
    if (input.currency !== "USD" || expectedCents === null || gotCents !== expectedCents) {
      await tx.payment.updateMany({
        where: { id: payment.id, status: "CREATED" },
        data: { status: "FAILED", providerCaptureId: input.captureId, rawResponse: toJson(input.raw) },
      });
      console.error(
        `[payments] capture amount mismatch payment=${payment.id} expected=USD ${payment.amountUsd?.toFixed(2)} ` +
          `received=${input.currency} ${input.value}`,
      );
      return done("REJECTED");
    }

    const markCaptured = async () => {
      const r = await tx.payment.updateMany({
        where: { id: payment.id, status: "CREATED" },
        data: { status: "CAPTURED", providerCaptureId: input.captureId, rawResponse: toJson(input.raw) },
      });
      if (r.count !== 1) throw new Error(`payment ${payment.id} changed under the booking lock`);
    };

    let confirmable = false;
    if (!forceRefund) {
      try {
        applyEvent(clockOf(booking), "PAYMENT_CAPTURED", now);
        confirmable = true;
      } catch (e) {
        if (!(e instanceof TransitionError)) throw e;
      }
    }

    if (confirmable) {
      try {
        const r = await tx.booking.updateMany({
          where: { id: booking.id, status: "AWAITING_PAYMENT" },
          data: { status: "CONFIRMED", statusChangedAt: now },
        });
        if (r.count !== 1) throw new Error(`booking ${booking.id} changed under its row lock`);
      } catch (e) {
        if (isExclusionViolation(e)) throw new ConfirmConflict();
        throw e;
      }
      await markCaptured();
      const lines = buildPayoutSchedule({
        breakdown: booking.priceSnapshot as unknown as PriceBreakdown,
        commissionRateBps: Math.round(Number(booking.commissionRate) * 10000),
      });
      await tx.payout.createMany({
        data: lines.map((l) => ({
          hostId: booking.room.property.hostId,
          bookingId: booking.id,
          dueAt: l.dueAt,
          periodStart: toDbDate(l.periodStart),
          periodEnd: toDbDate(l.periodEnd),
          rentKrw: l.rentKrw,
          depositKrw: l.depositKrw,
          commissionKrw: l.commissionKrw,
          payoutKrw: l.payoutKrw,
        })),
      });
      return done("CONFIRMED", true);
    }

    // Not confirmable (late, withdrawn, already confirmed by another payment, or 23P01): keep the
    // money recorded as captured, then refund it after commit.
    await markCaptured();
    let expired = false;
    if (booking.status === "AWAITING_PAYMENT" && effectiveStatus(clockOf(booking), now) === "EXPIRED_UNPAID") {
      const r = await tx.booking.updateMany({
        where: { id: booking.id, status: "AWAITING_PAYMENT" },
        data: { status: "EXPIRED_UNPAID", statusChangedAt: now },
      });
      expired = r.count === 1;
    }
    const usdValue = payment.amountUsd!.toFixed(2);
    const refund = await tx.refund.create({
      data: {
        paymentId: payment.id,
        amountKrw: payment.amountKrw,
        amountUsd: usdValue,
        reason: "LATE_PAYMENT",
        method: "PG",
        status: "PROCESSING",
      },
    });
    return {
      kind: "refund",
      bookingId: booking.id,
      paymentId: payment.id,
      refundId: refund.id,
      captureId: input.captureId,
      usdValue,
      expired,
    };
  });
}

export async function settleCapture(
  db: PrismaClient,
  input: SettleInput,
  now: Date,
  deps: PaymentDeps,
): Promise<SettleResult> {
  let out: TxOutcome;
  try {
    out = await settleTx(db, input, now, false);
  } catch (e) {
    if (!(e instanceof ConfirmConflict)) throw e;
    out = await settleTx(db, input, now, true);
  }

  if (out.kind === "done") {
    if (out.notifyConfirmed) await deps.notifier.notify("BOOKING_CONFIRMED", out.bookingId);
    return out.result;
  }

  // The expiry is committed: tell guest and host now, even if the refund below fails (a retry
  // reaches the refund path with expired=false and would never send it).
  if (out.expired) await deps.notifier.notify("BOOKING_EXPIRED", out.bookingId);

  // After commit: refund. refundKey makes the provider dedupe retries.
  let res: { refundId: string; status: string };
  try {
    res = await deps.provider.refundCapture({
      captureId: out.captureId,
      usdValue: out.usdValue,
      refundKey: `auto-${out.paymentId}`,
    });
  } catch (e) {
    await db.refund.updateMany({ where: { id: out.refundId, providerRefundId: null }, data: { status: "FAILED" } });
    console.error(`[payments] auto refund failed payment=${out.paymentId} refund=${out.refundId}`);
    throw e;
  }
  // PayPal refund statuses: COMPLETED, or PENDING = accepted by PayPal and still in progress
  // (e.g. funds being returned). Both count as refunded for us: the Refund row keeps the provider
  // status (PENDING stays visible to ops), Payment becomes REFUNDED and the guest is told.
  // Anything else (FAILED, CANCELLED, ...) is treated like a failed call: Refund FAILED, rethrow.
  const providerStatus = res.status || "COMPLETED";
  if (providerStatus !== "COMPLETED" && providerStatus !== "PENDING") {
    await db.refund.update({
      where: { id: out.refundId },
      data: { status: "FAILED", providerRefundId: res.refundId },
    });
    console.error(
      `[payments] auto refund not accepted payment=${out.paymentId} refund=${out.refundId} status=${providerStatus}`,
    );
    throw new Error(`auto refund for payment ${out.paymentId} returned status ${providerStatus}`);
  }
  const moved = await db.$transaction(async (tx) => {
    await tx.refund.update({
      where: { id: out.refundId },
      data: { status: providerStatus, providerRefundId: res.refundId },
    });
    const r = await tx.payment.updateMany({
      where: { id: out.paymentId, status: "CAPTURED" },
      data: { status: "REFUNDED" },
    });
    return r.count === 1;
  });
  // Only the call that moved the payment notifies (a concurrent retry may have finished first).
  if (moved) await deps.notifier.notify("LATE_PAYMENT_REFUNDED", out.bookingId);
  return "REFUNDED";
}

// ---------------------------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------------------------

export async function handlePayPalWebhook(
  db: PrismaClient,
  headers: Headers,
  rawBody: string,
  now: Date,
  deps: PaymentDeps,
): Promise<{ status: number }> {
  const ev = await deps.provider.verifyWebhook(headers, rawBody);
  if (!ev || !ev.eventId) return { status: 400 };

  const provider = deps.provider.name;
  const inserted = await db.webhookEvent.createMany({
    data: [{ provider, eventId: ev.eventId, payload: toJson(ev.raw), receivedAt: now }],
    skipDuplicates: true,
  });
  if (inserted.count === 0) {
    // Already received. A row never marked processed and older than the stale window means an
    // earlier attempt died mid-way (no 500 cleanup ran): claim it atomically and process again.
    // settleCapture is idempotent under the Booking row lock, so reprocessing is safe.
    const claimed = await db.webhookEvent.updateMany({
      where: {
        provider,
        eventId: ev.eventId,
        processedAt: null,
        receivedAt: { lt: new Date(now.getTime() - WEBHOOK_STALE_MS) },
      },
      data: { receivedAt: now },
    });
    if (claimed.count === 0) return { status: 200 }; // processed, or another delivery is on it
  }

  try {
    let result: string;
    if (ev.eventType !== CAPTURE_COMPLETED_EVENT) {
      result = "IGNORED_EVENT_TYPE";
    } else if (!ev.orderId || !ev.captureId) {
      result = "IGNORED_NO_ORDER_OR_CAPTURE";
    } else if (!(await db.payment.findUnique({ where: { providerOrderId: ev.orderId }, select: { id: true } }))) {
      result = "IGNORED_UNKNOWN_ORDER";
    } else {
      result = await settleCapture(
        db,
        { orderId: ev.orderId, captureId: ev.captureId, currency: ev.currency, value: ev.value, raw: ev.raw },
        now,
        deps,
      );
    }
    await db.webhookEvent.update({
      where: { provider_eventId: { provider, eventId: ev.eventId } },
      data: { processedAt: now, result },
    });
    return { status: 200 };
  } catch (e) {
    console.error(
      `[payments] webhook processing failed event=${ev.eventId} error=${e instanceof Error ? e.name : typeof e}`,
    );
    // Let the provider's retry start from scratch.
    await db.webhookEvent
      .deleteMany({ where: { provider, eventId: ev.eventId } })
      .catch(() => console.error(`[payments] could not remove webhook event ${ev.eventId}`));
    return { status: 500 };
  }
}
