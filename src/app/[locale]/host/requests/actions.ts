"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { TransitionError } from "@/domain/booking-state";
import { getSessionUser } from "@/server/auth/session";
import { getBookingDeps } from "@/server/bookings/deps";
import { BookingError } from "@/server/bookings/errors";
import { approveBooking, declineBooking } from "@/server/bookings/host-decision";
import { prisma } from "@/server/db";

/** `error` is a key under host.requests.errors. */
export type RequestActionState = { error?: string };

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

function errorCode(e: unknown, context: string): string {
  if (e instanceof BookingError || e instanceof TransitionError) return e.code;
  console.error(`${context} failed:`, e instanceof Error ? e.message : "unknown error");
  return "UNKNOWN";
}

async function decide(
  bookingId: string,
  fn: typeof approveBooking,
  context: string,
): Promise<RequestActionState> {
  // Fail closed: anonymous users and non-hosts never reach the service.
  const user = await getSessionUser();
  if (!user || !user.isHost) return { error: "NOT_HOST" };
  const parsed = id.safeParse(bookingId);
  if (!parsed.success) return { error: "INVALID_INPUT" };
  try {
    await fn(prisma, user.id, parsed.data, new Date(), getBookingDeps());
  } catch (e) {
    return { error: errorCode(e, context) };
  }
  refresh();
  return {};
}

export async function approveBookingAction(
  bookingId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- signature required by useActionState
  _prev: RequestActionState,
): Promise<RequestActionState> {
  return decide(bookingId, approveBooking, "Approve");
}

export async function declineBookingAction(
  bookingId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- signature required by useActionState
  _prev: RequestActionState,
): Promise<RequestActionState> {
  return decide(bookingId, declineBooking, "Decline");
}
