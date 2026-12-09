import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { TransitionError } from "@/domain/booking-state";
import { createRecordingNotifier } from "@/server/notifications/notifier";
import { requestBooking, withdrawBooking } from "@/server/bookings/request-booking";
import { approveBooking } from "@/server/bookings/host-decision";
import { createFakeProvider, type FakeProviderOptions } from "@/server/payments/fake-provider";
import { PayPalError } from "@/server/payments/paypal-provider";
import type { FxSource } from "@/server/payments/fx";
import type { PaymentProvider, WebhookCapture } from "@/server/payments/provider";
import {
  capturePaymentOrder,
  createPaymentOrder,
  handlePayPalWebhook,
  settleCapture,
  type PaymentDeps,
} from "@/server/payments/payment-service";
import { db } from "./setup";
import { NOW, seedBookable } from "./booking-helpers";

const fx: FxSource = { krwPerUsd: async () => 1400 };
const HOUR = 3600_000;
const AFTER_DEADLINE = new Date(NOW.getTime() + 25 * HOUR); // payment deadline = NOW + 24h

function mkDeps(opts: FakeProviderOptions = {}, provider?: PaymentProvider) {
  const fake = createFakeProvider(opts);
  const notifier = createRecordingNotifier();
  const deps: PaymentDeps = { provider: provider ?? fake, fx, notifier };
  return { deps, fake, notifier };
}

/** Approved AWAITING_PAYMENT booking: 2027-03-15 -> 2027-05-24 (2 months + 9 nights), total 2380000. */
async function seedApproved() {
  const s = await seedBookable();
  const n = createRecordingNotifier();
  const { id } = await requestBooking(
    db, s.guestIds[0],
    { roomId: s.roomId, checkIn: "2027-03-15", checkOut: "2027-05-24", occupants: 1, termsAccepted: true },
    NOW, { notifier: n },
  );
  await approveBooking(db, s.hostUserId, id, NOW, { notifier: n });
  const hostProfile = await db.hostProfile.findUniqueOrThrow({ where: { userId: s.hostUserId } });
  return { ...s, bookingId: id, guestId: s.guestIds[0], hostProfileId: hostProfile.id };
}

const bookingStatus = async (id: string) => (await db.booking.findUniqueOrThrow({ where: { id } })).status;

describe("createPaymentOrder", () => {
  it("creates a CREATED payment with USD 1700.00 at rate 1400", async () => {
    const s = await seedApproved();
    const { deps } = mkDeps();
    const r = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    expect(r.orderId).toMatch(/^FAKE-/);
    expect(r.usdValue).toBe("1700.00");
    expect(r.krwPerUsd).toBe(1400);
    const p = await db.payment.findUniqueOrThrow({ where: { providerOrderId: r.orderId } });
    expect(p.status).toBe("CREATED");
    expect(p.provider).toBe("fake");
    expect(p.amountKrw).toBe(2380000);
    expect(p.amountUsd?.toFixed(2)).toBe("1700.00");
    expect(Number(p.fxRate)).toBe(1400);
  });

  it("reuses the CREATED order when the USD amount is unchanged, creates a new one otherwise", async () => {
    const s = await seedApproved();
    const { deps } = mkDeps();
    const a = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    const b = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    expect(b.orderId).toBe(a.orderId);
    const c = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, {
      ...deps, fx: { krwPerUsd: async () => 1350 },
    });
    expect(c.orderId).not.toBe(a.orderId);
    expect(c.usdValue).toBe("1762.96");
    expect(await db.payment.count({ where: { bookingId: s.bookingId } })).toBe(2);
  });

  it("rejects another user with FORBIDDEN", async () => {
    const s = await seedApproved();
    const { deps } = mkDeps();
    await expect(createPaymentOrder(db, s.guestIds[1], s.bookingId, NOW, deps)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(await db.payment.count()).toBe(0);
  });

  it("past the payment deadline: DEADLINE_PASSED (Review Focus 5)", async () => {
    const s = await seedApproved();
    const { deps } = mkDeps();
    const p = createPaymentOrder(db, s.guestId, s.bookingId, AFTER_DEADLINE, deps);
    await expect(p).rejects.toBeInstanceOf(TransitionError);
    await expect(p).rejects.toMatchObject({ code: "DEADLINE_PASSED" });
    expect(await db.payment.count()).toBe(0);
  });

  it("non-payable status: INVALID_TRANSITION", async () => {
    const s = await seedApproved();
    await withdrawBooking(db, s.guestId, s.bookingId, NOW, { notifier: createRecordingNotifier() });
    const { deps } = mkDeps();
    await expect(createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps)).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
  });
});

describe("capturePaymentOrder", () => {
  it("confirms the booking, schedules 3 payouts and notifies BOOKING_CONFIRMED", async () => {
    const s = await seedApproved();
    const { deps, notifier, fake } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    const r = await capturePaymentOrder(db, s.guestId, orderId, NOW, deps);
    expect(r.outcome).toBe("CONFIRMED");
    expect(await bookingStatus(s.bookingId)).toBe("CONFIRMED");
    const p = await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId } });
    expect(p.status).toBe("CAPTURED");
    expect(p.providerCaptureId).toMatch(/^FAKE-C-/);
    expect(p.rawResponse).toBeTruthy();

    const payouts = await db.payout.findMany({ where: { bookingId: s.bookingId }, orderBy: { dueAt: "asc" } });
    expect(payouts).toHaveLength(3);
    expect(payouts.every((x) => x.hostId === s.hostProfileId)).toBe(true);
    expect(payouts[0]!.depositKrw).toBe(1000000);
    expect(payouts.slice(1).every((x) => x.depositKrw === 0)).toBe(true);
    expect(payouts.map((x) => x.rentKrw)).toEqual([600000, 600000, 180000]);
    expect(payouts.map((x) => x.commissionKrw)).toEqual([60000, 60000, 18000]);
    const sum = payouts.reduce((a, x) => a + x.payoutKrw + x.commissionKrw, 0);
    expect(sum).toBe(2380000);

    expect(notifier.calls).toEqual([{ kind: "BOOKING_CONFIRMED", bookingId: s.bookingId }]);
    expect(fake.refunds).toEqual([]);
  });

  it("is idempotent: a second capture call does not hit the provider and reports ALREADY_CONFIRMED", async () => {
    const s = await seedApproved();
    let captures = 0;
    const { deps, notifier } = mkDeps({ captureOverride: () => { captures++; return {}; } });
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    await capturePaymentOrder(db, s.guestId, orderId, NOW, deps);
    const again = await capturePaymentOrder(db, s.guestId, orderId, NOW, deps);
    expect(again.outcome).toBe("ALREADY_CONFIRMED");
    expect(captures).toBe(1);
    expect(notifier.calls).toHaveLength(1);
  });

  it("not COMPLETED: NOT_COMPLETED and no DB change", async () => {
    const s = await seedApproved();
    const { deps, notifier } = mkDeps({ captureOverride: () => ({ status: "PENDING" }) });
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    const r = await capturePaymentOrder(db, s.guestId, orderId, NOW, deps);
    expect(r.outcome).toBe("NOT_COMPLETED");
    expect(await bookingStatus(s.bookingId)).toBe("AWAITING_PAYMENT");
    expect((await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId } })).status).toBe("CREATED");
    expect(notifier.calls).toEqual([]);
  });

  it("PayPal 422 decline (INSTRUMENT_DECLINED): NOT_COMPLETED; other errors propagate", async () => {
    const s = await seedApproved();
    const base = createFakeProvider();
    let err: Error = new PayPalError(422, "UNPROCESSABLE_ENTITY", "dbg", ["INSTRUMENT_DECLINED"]);
    const provider: PaymentProvider = { ...base, captureOrder: async () => { throw err; } };
    const { deps } = mkDeps({}, provider);
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    expect((await capturePaymentOrder(db, s.guestId, orderId, NOW, deps)).outcome).toBe("NOT_COMPLETED");
    expect(await bookingStatus(s.bookingId)).toBe("AWAITING_PAYMENT");
    err = new PayPalError(500, "INTERNAL_SERVER_ERROR", "dbg", []);
    await expect(capturePaymentOrder(db, s.guestId, orderId, NOW, deps)).rejects.toBe(err);
  });

  it("someone else's order: FORBIDDEN (Review Focus 4)", async () => {
    const s = await seedApproved();
    const { deps } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    await expect(capturePaymentOrder(db, s.guestIds[1], orderId, NOW, deps)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(await bookingStatus(s.bookingId)).toBe("AWAITING_PAYMENT");
  });

  it("amount mismatch: REJECTED, payment FAILED, booking stays AWAITING_PAYMENT, no notification", async () => {
    const s = await seedApproved();
    const { deps, notifier, fake } = mkDeps({ captureOverride: () => ({ value: "1.00" }) });
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    const r = await capturePaymentOrder(db, s.guestId, orderId, NOW, deps);
    expect(r.outcome).toBe("REJECTED");
    expect(await bookingStatus(s.bookingId)).toBe("AWAITING_PAYMENT");
    const p = await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId } });
    expect(p.status).toBe("FAILED");
    expect(p.rawResponse).toBeTruthy();
    expect(await db.payout.count()).toBe(0);
    expect(notifier.calls).toEqual([]);
    expect(fake.refunds).toEqual([]);
  });

  it("wrong currency: REJECTED", async () => {
    const s = await seedApproved();
    const { deps } = mkDeps({ captureOverride: () => ({ currency: "EUR" }) });
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    expect((await capturePaymentOrder(db, s.guestId, orderId, NOW, deps)).outcome).toBe("REJECTED");
    expect(await bookingStatus(s.bookingId)).toBe("AWAITING_PAYMENT");
  });
});

/** Captures the order directly at the fake provider (PayPal completed it) and returns the settle input. */
async function captureAtProvider(fake: PaymentProvider, orderId: string) {
  const cap = await fake.captureOrder({ orderId, paymentId: "x" });
  return { orderId, captureId: cap.captureId!, currency: "USD", value: "1700.00", raw: cap.raw };
}

describe("capture of a booking that is no longer payable (EXPIRED)", () => {
  it("after the payment deadline: EXPIRED, provider not called, nothing written or notified", async () => {
    const s = await seedApproved();
    let captures = 0;
    const { deps, notifier, fake } = mkDeps({ captureOverride: () => { captures++; return {}; } });
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    const r = await capturePaymentOrder(db, s.guestId, orderId, AFTER_DEADLINE, deps);
    expect(r.outcome).toBe("EXPIRED");
    expect(captures).toBe(0);
    expect(fake.refunds).toEqual([]);
    expect((await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId } })).status).toBe("CREATED");
    expect(await db.refund.count()).toBe(0);
    expect(notifier.calls).toEqual([]);
  });

  it("after the guest withdrew: EXPIRED, provider not called", async () => {
    const s = await seedApproved();
    let captures = 0;
    const { deps, fake } = mkDeps({ captureOverride: () => { captures++; return {}; } });
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    await withdrawBooking(db, s.guestId, s.bookingId, NOW, { notifier: createRecordingNotifier() });
    expect((await capturePaymentOrder(db, s.guestId, orderId, NOW, deps)).outcome).toBe("EXPIRED");
    expect(captures).toBe(0);
    expect(fake.refunds).toEqual([]);
    expect(await bookingStatus(s.bookingId)).toBe("CANCELLED");
  });

  it("already-settled payments keep their outcome after the deadline (early returns first)", async () => {
    const s = await seedApproved();
    const { deps } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    expect((await capturePaymentOrder(db, s.guestId, orderId, NOW, deps)).outcome).toBe("CONFIRMED");
    expect((await capturePaymentOrder(db, s.guestId, orderId, AFTER_DEADLINE, deps)).outcome).toBe("ALREADY_CONFIRMED");
  });
});

describe("late payment auto refund (Review Focus 2)", () => {
  it("capture completed at PayPal after the deadline: settle REFUNDED, booking EXPIRED_UNPAID, one PG refund", async () => {
    const s = await seedApproved();
    const { deps, notifier, fake } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    expect(await settleCapture(db, await captureAtProvider(fake, orderId), AFTER_DEADLINE, deps)).toBe("REFUNDED");
    expect(await bookingStatus(s.bookingId)).toBe("EXPIRED_UNPAID");
    const p = await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId }, include: { refunds: true } });
    expect(p.status).toBe("REFUNDED");
    expect(p.refunds).toHaveLength(1);
    expect(p.refunds[0]!).toMatchObject({ amountKrw: 2380000, method: "PG", reason: "LATE_PAYMENT", status: "COMPLETED" });
    expect(p.refunds[0]!.amountUsd?.toFixed(2)).toBe("1700.00");
    expect(p.refunds[0]!.providerRefundId).toMatch(/^FAKE-R-/);
    expect(fake.refunds).toEqual([
      { captureId: p.providerCaptureId, usdValue: "1700.00", refundKey: `auto-${p.id}` },
    ]);
    expect(await db.payout.count()).toBe(0);
    expect(notifier.calls).toEqual([
      { kind: "BOOKING_EXPIRED", bookingId: s.bookingId },
      { kind: "LATE_PAYMENT_REFUNDED", bookingId: s.bookingId },
    ]);

    // Idempotent: replaying the capture refunds nothing more.
    const again = await capturePaymentOrder(db, s.guestId, orderId, AFTER_DEADLINE, deps);
    expect(again.outcome).toBe("REFUNDED");
    expect(fake.refunds).toHaveLength(1);
    expect(await db.refund.count()).toBe(1);
  });

  it("payment arriving after the guest withdrew (CANCELLED): REFUNDED, status unchanged", async () => {
    const s = await seedApproved();
    const { deps, notifier, fake } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    await withdrawBooking(db, s.guestId, s.bookingId, NOW, { notifier: createRecordingNotifier() });
    expect(await settleCapture(db, await captureAtProvider(fake, orderId), NOW, deps)).toBe("REFUNDED");
    expect(await bookingStatus(s.bookingId)).toBe("CANCELLED");
    expect(fake.refunds).toHaveLength(1);
    expect(await db.refund.count()).toBe(1);
    expect(notifier.calls).toEqual([{ kind: "LATE_PAYMENT_REFUNDED", bookingId: s.bookingId }]);
  });

  it("refund failure: Refund row FAILED, payment stays CAPTURED, error rethrown; retry refunds once", async () => {
    const s = await seedApproved();
    const base = createFakeProvider();
    let fail = true;
    const provider: PaymentProvider = {
      ...base,
      refundCapture: async (input) => {
        if (fail) throw new Error("paypal down");
        return base.refundCapture(input);
      },
    };
    const { deps, notifier } = mkDeps({}, provider);
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    const cap = await base.captureOrder({ orderId, paymentId: "x" });
    const input = { orderId, captureId: cap.captureId!, currency: "USD", value: "1700.00", raw: cap.raw };

    await expect(settleCapture(db, input, AFTER_DEADLINE, deps)).rejects.toThrow("paypal down");
    let p = await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId }, include: { refunds: true } });
    expect(p.status).toBe("CAPTURED");
    expect(p.refunds.map((r) => r.status)).toEqual(["FAILED"]);
    expect(await bookingStatus(s.bookingId)).toBe("EXPIRED_UNPAID");
    // The committed expiry is announced even though the refund failed.
    expect(notifier.calls).toEqual([{ kind: "BOOKING_EXPIRED", bookingId: s.bookingId }]);

    fail = false;
    expect(await settleCapture(db, input, AFTER_DEADLINE, deps)).toBe("REFUNDED");
    p = await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId }, include: { refunds: true } });
    expect(p.status).toBe("REFUNDED");
    expect(p.refunds.map((r) => r.status)).toEqual(["COMPLETED"]);
    expect(base.refunds).toEqual([{ captureId: cap.captureId, usdValue: "1700.00", refundKey: `auto-${p.id}` }]);
    expect(notifier.calls).toEqual([
      { kind: "BOOKING_EXPIRED", bookingId: s.bookingId },
      { kind: "LATE_PAYMENT_REFUNDED", bookingId: s.bookingId },
    ]);
  });

  it("provider refund PENDING: Refund PENDING with id, Payment REFUNDED, guest notified", async () => {
    const s = await seedApproved();
    const base = createFakeProvider();
    const provider: PaymentProvider = {
      ...base,
      refundCapture: async (input) => ({ ...(await base.refundCapture(input)), status: "PENDING" }),
    };
    const { deps, notifier } = mkDeps({}, provider);
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    expect(await settleCapture(db, await captureAtProvider(base, orderId), AFTER_DEADLINE, deps)).toBe("REFUNDED");
    const p = await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId }, include: { refunds: true } });
    expect(p.status).toBe("REFUNDED");
    expect(p.refunds).toHaveLength(1);
    expect(p.refunds[0]!.status).toBe("PENDING");
    expect(p.refunds[0]!.providerRefundId).toMatch(/^FAKE-R-/);
    expect(notifier.calls.map((c) => c.kind)).toEqual(["BOOKING_EXPIRED", "LATE_PAYMENT_REFUNDED"]);
  });

  it("provider refund status other than COMPLETED/PENDING: Refund FAILED, payment CAPTURED, error", async () => {
    const s = await seedApproved();
    const base = createFakeProvider();
    const provider: PaymentProvider = {
      ...base,
      refundCapture: async (input) => ({ ...(await base.refundCapture(input)), status: "CANCELLED" }),
    };
    const { deps, notifier } = mkDeps({}, provider);
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    await expect(
      settleCapture(db, await captureAtProvider(base, orderId), AFTER_DEADLINE, deps),
    ).rejects.toThrow(/CANCELLED/);
    const p = await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId }, include: { refunds: true } });
    expect(p.status).toBe("CAPTURED");
    expect(p.refunds.map((r) => r.status)).toEqual(["FAILED"]);
    expect(notifier.calls.map((c) => c.kind)).toEqual(["BOOKING_EXPIRED"]);
  });

  it("only LATE_PAYMENT refunds count: a confirmed payment with another refund is ALREADY_CONFIRMED", async () => {
    const s = await seedApproved();
    const { deps } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    await capturePaymentOrder(db, s.guestId, orderId, NOW, deps);
    const p = await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId } });
    await db.refund.create({
      data: { paymentId: p.id, amountKrw: 100000, reason: "HOST_CANCEL", method: "MANUAL", status: "COMPLETED" },
    });
    expect((await capturePaymentOrder(db, s.guestId, orderId, NOW, deps)).outcome).toBe("ALREADY_CONFIRMED");
    const cap = { orderId, captureId: p.providerCaptureId!, currency: "USD", value: "1700.00", raw: {} };
    expect(await settleCapture(db, cap, NOW, deps)).toBe("ALREADY_CONFIRMED");
  });

  it("23P01 on the CONFIRMED write: refunds, booking status left as-is before the deadline", async () => {
    // The booking_no_overlap set already contains the AWAITING_PAYMENT row, so a real 23P01 on
    // AWAITING_PAYMENT -> CONFIRMED cannot be produced against the DB; inject it at the client.
    const s = await seedApproved();
    const { deps, notifier, fake } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    const cap = await fake.captureOrder({ orderId, paymentId: "x" });
    const exclusion = Object.assign(new Error("exclusion"), { code: "23P01" });
    const failing = new Proxy(db, {
      get(target, prop, recv) {
        if (prop !== "$transaction") return Reflect.get(target, prop, recv);
        return (fn: (tx: unknown) => Promise<unknown>, opts?: unknown) =>
          target.$transaction(async (tx) => {
            const txp = new Proxy(tx, {
              get(t, p, r) {
                if (p !== "booking") return Reflect.get(t, p, r);
                const booking = t.booking;
                return new Proxy(booking, {
                  get(b, bp, br) {
                    if (bp !== "updateMany") return Reflect.get(b, bp, br);
                    return async (args: { data: { status?: string } }) => {
                      if (args.data.status === "CONFIRMED") throw exclusion;
                      return b.updateMany(args as never);
                    };
                  },
                });
              },
            });
            return fn(txp);
          }, opts as never);
      },
    }) as PrismaClient;
    const r = await settleCapture(
      failing,
      { orderId, captureId: cap.captureId!, currency: "USD", value: "1700.00", raw: cap.raw },
      NOW, deps,
    );
    expect(r).toBe("REFUNDED");
    expect(await bookingStatus(s.bookingId)).toBe("AWAITING_PAYMENT");
    expect(fake.refunds).toHaveLength(1);
    expect(await db.payout.count()).toBe(0);
    expect((await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId } })).status).toBe("REFUNDED");
    expect(notifier.calls).toEqual([{ kind: "LATE_PAYMENT_REFUNDED", bookingId: s.bookingId }]);
  });
});

describe("settleCapture duplicate handling (Review Focus 3)", () => {
  it("the same capture twice: second is ALREADY_CONFIRMED and payouts stay at 3", async () => {
    const s = await seedApproved();
    const { deps, fake, notifier } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    const cap = await fake.captureOrder({ orderId, paymentId: "x" });
    const input = { orderId, captureId: cap.captureId!, currency: "USD", value: "1700.00", raw: cap.raw };
    expect(await settleCapture(db, input, NOW, deps)).toBe("CONFIRMED");
    expect(await settleCapture(db, input, NOW, deps)).toBe("ALREADY_CONFIRMED");
    expect(await db.payout.count({ where: { bookingId: s.bookingId } })).toBe(3);
    expect(notifier.calls).toEqual([{ kind: "BOOKING_CONFIRMED", bookingId: s.bookingId }]);
  });

  it("concurrent settles of the same capture confirm exactly once", async () => {
    const s = await seedApproved();
    const { deps, fake, notifier } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, deps);
    const cap = await fake.captureOrder({ orderId, paymentId: "x" });
    const input = { orderId, captureId: cap.captureId!, currency: "USD", value: "1700.00", raw: cap.raw };
    const rs = await Promise.all([settleCapture(db, input, NOW, deps), settleCapture(db, input, NOW, deps)]);
    expect(rs.sort()).toEqual(["ALREADY_CONFIRMED", "CONFIRMED"]);
    expect(await db.payout.count()).toBe(3);
    expect(notifier.calls).toHaveLength(1);
  });
});

describe("handlePayPalWebhook", () => {
  function webhookDeps(event: WebhookCapture | null) {
    const base = createFakeProvider();
    const provider: PaymentProvider = { ...base, verifyWebhook: async () => event };
    return { ...mkDeps({}, provider), base };
  }

  it("verification failure: 400 and no DB change", async () => {
    const s = await seedApproved();
    const { deps } = webhookDeps(null);
    const r = await handlePayPalWebhook(db, new Headers(), "{}", NOW, deps);
    expect(r.status).toBe(400);
    expect(await db.webhookEvent.count()).toBe(0);
    expect(await bookingStatus(s.bookingId)).toBe("AWAITING_PAYMENT");
  });

  it("PAYMENT.CAPTURE.COMPLETED confirms; the same eventId again is 200 with a single WebhookEvent", async () => {
    const s = await seedApproved();
    const { deps: d0, fake } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, d0);
    const cap = await fake.captureOrder({ orderId, paymentId: "x" });
    const event: WebhookCapture = {
      eventId: "WH-1", eventType: "PAYMENT.CAPTURE.COMPLETED", orderId,
      captureId: cap.captureId, currency: "USD", value: "1700.00", raw: { id: "WH-1" },
    };
    const { deps, notifier } = webhookDeps(event);
    expect((await handlePayPalWebhook(db, new Headers(), "{}", NOW, deps)).status).toBe(200);
    expect(await bookingStatus(s.bookingId)).toBe("CONFIRMED");
    expect((await handlePayPalWebhook(db, new Headers(), "{}", NOW, deps)).status).toBe(200);
    const evs = await db.webhookEvent.findMany();
    expect(evs).toHaveLength(1);
    expect(evs[0]!).toMatchObject({ provider: "fake", eventId: "WH-1", result: "CONFIRMED" });
    expect(evs[0]!.processedAt?.toISOString()).toBe(NOW.toISOString());
    expect(await db.payout.count()).toBe(3);
    expect(notifier.calls).toEqual([{ kind: "BOOKING_CONFIRMED", bookingId: s.bookingId }]);
  });

  it("other event types and unknown orders are recorded and acknowledged without settling", async () => {
    const s = await seedApproved();
    const { deps: d0 } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, d0);
    const mk = (eventId: string, eventType: string, oid: string | null): WebhookCapture => ({
      eventId, eventType, orderId: oid, captureId: "C-1", currency: "USD", value: "1700.00", raw: {},
    });
    for (const ev of [
      mk("WH-a", "PAYMENT.CAPTURE.DENIED", orderId),
      mk("WH-b", "PAYMENT.CAPTURE.COMPLETED", null),
      mk("WH-c", "PAYMENT.CAPTURE.COMPLETED", "NO-SUCH-ORDER"),
    ]) {
      const { deps } = webhookDeps(ev);
      expect((await handlePayPalWebhook(db, new Headers(), "{}", NOW, deps)).status).toBe(200);
    }
    const evs = await db.webhookEvent.findMany({ orderBy: { eventId: "asc" } });
    expect(evs.map((e) => e.eventId)).toEqual(["WH-a", "WH-b", "WH-c"]);
    expect(evs.every((e) => e.processedAt !== null && e.result !== null)).toBe(true);
    expect(await bookingStatus(s.bookingId)).toBe("AWAITING_PAYMENT");
  });

  it("late capture via webhook (after the deadline): auto refund, booking EXPIRED_UNPAID", async () => {
    const s = await seedApproved();
    const { deps: d0, fake } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, d0);
    const cap = await fake.captureOrder({ orderId, paymentId: "x" });
    const event: WebhookCapture = {
      eventId: "WH-LATE", eventType: "PAYMENT.CAPTURE.COMPLETED", orderId,
      captureId: cap.captureId, currency: "USD", value: "1700.00", raw: {},
    };
    const { deps, notifier, base } = webhookDeps(event);
    expect((await handlePayPalWebhook(db, new Headers(), "{}", AFTER_DEADLINE, deps)).status).toBe(200);
    expect(await bookingStatus(s.bookingId)).toBe("EXPIRED_UNPAID");
    expect(base.refunds).toHaveLength(1);
    expect((await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId } })).status).toBe("REFUNDED");
    expect((await db.webhookEvent.findFirstOrThrow()).result).toBe("REFUNDED");
    expect(notifier.calls.map((c) => c.kind)).toEqual(["BOOKING_EXPIRED", "LATE_PAYMENT_REFUNDED"]);
  });

  describe("stale unprocessed WebhookEvent (process died after the insert)", () => {
    async function seedStale(receivedAt: Date) {
      const s = await seedApproved();
      const { deps: d0, fake } = mkDeps();
      const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, d0);
      const cap = await fake.captureOrder({ orderId, paymentId: "x" });
      const event: WebhookCapture = {
        eventId: "WH-STALE", eventType: "PAYMENT.CAPTURE.COMPLETED", orderId,
        captureId: cap.captureId, currency: "USD", value: "1700.00", raw: {},
      };
      await db.webhookEvent.create({
        data: { provider: "fake", eventId: "WH-STALE", payload: {}, receivedAt, processedAt: null },
      });
      return { s, event, orderId };
    }

    it("older than 5 minutes: the redelivery reprocesses it (late capture -> refund)", async () => {
      const { s, event, orderId } = await seedStale(new Date(AFTER_DEADLINE.getTime() - 6 * 60_000));
      const { deps, notifier, base } = webhookDeps(event);
      expect((await handlePayPalWebhook(db, new Headers(), "{}", AFTER_DEADLINE, deps)).status).toBe(200);
      expect(await bookingStatus(s.bookingId)).toBe("EXPIRED_UNPAID");
      expect(base.refunds).toHaveLength(1);
      expect((await db.payment.findUniqueOrThrow({ where: { providerOrderId: orderId } })).status).toBe("REFUNDED");
      const evs = await db.webhookEvent.findMany();
      expect(evs).toHaveLength(1);
      expect(evs[0]!.result).toBe("REFUNDED");
      expect(evs[0]!.processedAt?.toISOString()).toBe(AFTER_DEADLINE.toISOString());
      expect(notifier.calls.map((c) => c.kind)).toEqual(["BOOKING_EXPIRED", "LATE_PAYMENT_REFUNDED"]);

      // Processed now: a further redelivery does nothing.
      expect((await handlePayPalWebhook(db, new Headers(), "{}", AFTER_DEADLINE, deps)).status).toBe(200);
      expect(base.refunds).toHaveLength(1);
    });

    it("older than 5 minutes, before the deadline: the redelivery confirms the booking", async () => {
      const { s, event } = await seedStale(new Date(NOW.getTime() - 10 * 60_000));
      const { deps } = webhookDeps(event);
      expect((await handlePayPalWebhook(db, new Headers(), "{}", NOW, deps)).status).toBe(200);
      expect(await bookingStatus(s.bookingId)).toBe("CONFIRMED");
      expect(await db.payout.count()).toBe(3);
    });

    it("younger than 5 minutes: 200 without processing (another delivery may still be on it)", async () => {
      const { s, event } = await seedStale(new Date(NOW.getTime() - 60_000));
      const { deps, notifier } = webhookDeps(event);
      expect((await handlePayPalWebhook(db, new Headers(), "{}", NOW, deps)).status).toBe(200);
      expect(await bookingStatus(s.bookingId)).toBe("AWAITING_PAYMENT");
      expect((await db.webhookEvent.findFirstOrThrow()).processedAt).toBeNull();
      expect(notifier.calls).toEqual([]);
    });
  });

  it("processing error: 500 and the WebhookEvent row is removed so the retry starts over", async () => {
    const s = await seedApproved();
    const { deps: d0, fake } = mkDeps();
    const { orderId } = await createPaymentOrder(db, s.guestId, s.bookingId, NOW, d0);
    const cap = await fake.captureOrder({ orderId, paymentId: "x" });
    const event: WebhookCapture = {
      eventId: "WH-2", eventType: "PAYMENT.CAPTURE.COMPLETED", orderId,
      captureId: cap.captureId, currency: "USD", value: "1700.00", raw: {},
    };
    let fail = true;
    const provider: PaymentProvider = {
      ...fake,
      verifyWebhook: async () => event,
      refundCapture: async (input) => {
        if (fail) throw new Error("paypal down");
        return fake.refundCapture(input);
      },
    };
    const { deps } = mkDeps({}, provider);
    expect((await handlePayPalWebhook(db, new Headers(), "{}", AFTER_DEADLINE, deps)).status).toBe(500);
    expect(await db.webhookEvent.count()).toBe(0);
    fail = false;
    expect((await handlePayPalWebhook(db, new Headers(), "{}", AFTER_DEADLINE, deps)).status).toBe(200);
    expect(await db.webhookEvent.count()).toBe(1);
    expect(fake.refunds).toHaveLength(1);
    expect(await db.refund.count()).toBe(1);
  });
});
