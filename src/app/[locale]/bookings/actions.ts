"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { TransitionError } from "@/domain/booking-state";
import { StayRuleError } from "@/domain/pricing";
import { safeNextPath } from "@/server/auth/next-path";
import { getSessionUser } from "@/server/auth/session";
import { getBookingDeps } from "@/server/bookings/deps";
import { BookingError } from "@/server/bookings/errors";
import { requestBooking, withdrawBooking } from "@/server/bookings/request-booking";
import { prisma } from "@/server/db";
import {
  capturePaymentOrder,
  createPaymentOrder,
  type CaptureOutcome,
} from "@/server/payments/payment-service";

/** `error` is a key under booking.errors. */
export type BookingActionState = { error?: string };
export type CreateOrderResult = { orderId?: string; error?: string };
export type CaptureOrderResult = { outcome?: CaptureOutcome; error?: string };

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const orderId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

const requestSchema = z.object({
  propertyId: id,
  roomId: id,
  checkIn: localDate,
  checkOut: localDate,
  occupants: z.coerce.number().int().min(1).max(20),
  termsAccepted: z.boolean(),
});

/** Maps a service failure to a booking.errors key; anything unexpected is logged and generic. */
function errorCode(e: unknown, context: string): string {
  if (e instanceof BookingError || e instanceof StayRuleError || e instanceof TransitionError) {
    return e.code;
  }
  console.error(`${context} failed:`, e instanceof Error ? e.message : "unknown error");
  return "UNKNOWN";
}

/** Booking request from the property page. Anonymous callers go to sign-in and come back. */
export async function requestBookingAction(
  _prev: BookingActionState,
  formData: FormData,
): Promise<BookingActionState> {
  const locale = await getLocale();
  const field = (k: string) => String(formData.get(k) ?? "").trim();

  const user = await getSessionUser();
  if (!user) {
    const pid = id.safeParse(field("propertyId"));
    let back = pid.success ? `/${locale}/properties/${pid.data}` : `/${locale}/search`;
    const ci = localDate.safeParse(field("checkIn"));
    const co = localDate.safeParse(field("checkOut"));
    if (pid.success && ci.success && co.success) {
      back += `?${new URLSearchParams({ checkIn: ci.data, checkOut: co.data })}`;
    }
    const next = safeNextPath(back, `/${locale}`);
    redirect(`/${locale}/sign-in?next=${encodeURIComponent(next)}`);
  }

  const parsed = requestSchema.safeParse({
    propertyId: field("propertyId"),
    roomId: field("roomId"),
    checkIn: field("checkIn"),
    checkOut: field("checkOut"),
    occupants: field("occupants"),
    termsAccepted: formData.get("termsAccepted") === "on",
  });
  if (!parsed.success) {
    const path = String(parsed.error.issues[0]?.path[0] ?? "");
    if (path === "checkIn" || path === "checkOut") return { error: "INVALID_RANGE" };
    if (path === "occupants") return { error: "INVALID_OCCUPANTS" };
    return { error: "INVALID_INPUT" };
  }

  let bookingId: string;
  try {
    const { roomId, checkIn, checkOut, occupants, termsAccepted } = parsed.data;
    ({ id: bookingId } = await requestBooking(
      prisma,
      user.id,
      { roomId, checkIn, checkOut, occupants, termsAccepted },
      new Date(),
      getBookingDeps(),
    ));
  } catch (e) {
    return { error: errorCode(e, "Booking request") };
  }
  refresh();
  redirect(`/${locale}/bookings/${bookingId}`);
}

/** Guest withdraws their own REQUESTED / AWAITING_PAYMENT booking. */
export async function withdrawBookingAction(
  bookingId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- signature required by useActionState
  _prev: BookingActionState,
): Promise<BookingActionState> {
  const user = await getSessionUser();
  if (!user) return { error: "FORBIDDEN" };
  const parsed = id.safeParse(bookingId);
  if (!parsed.success) return { error: "INVALID_INPUT" };
  try {
    await withdrawBooking(prisma, user.id, parsed.data, new Date(), getBookingDeps());
  } catch (e) {
    return { error: errorCode(e, "Withdraw") };
  }
  refresh();
  return {};
}

/** Creates (or reuses) a provider order for the guest's AWAITING_PAYMENT booking. */
export async function createOrderAction(bookingId: string): Promise<CreateOrderResult> {
  const user = await getSessionUser();
  if (!user) return { error: "FORBIDDEN" };
  const parsed = id.safeParse(bookingId);
  if (!parsed.success) return { error: "INVALID_INPUT" };
  try {
    const { orderId } = await createPaymentOrder(prisma, user.id, parsed.data, new Date(), getBookingDeps());
    return { orderId };
  } catch (e) {
    return { error: errorCode(e, "Create order") };
  }
}

/** Captures an approved order; the outcome is shown to the guest and the page is refreshed. */
export async function captureOrderAction(providerOrderId: string): Promise<CaptureOrderResult> {
  const user = await getSessionUser();
  if (!user) return { error: "FORBIDDEN" };
  const parsed = orderId.safeParse(providerOrderId);
  if (!parsed.success) return { error: "INVALID_INPUT" };
  let outcome: CaptureOutcome;
  try {
    ({ outcome } = await capturePaymentOrder(prisma, user.id, parsed.data, new Date(), getBookingDeps()));
  } catch (e) {
    return { error: errorCode(e, "Capture order") };
  }
  refresh();
  return { outcome };
}
