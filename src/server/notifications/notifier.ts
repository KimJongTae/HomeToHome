import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { EmailSender } from "@/server/email/sender";
import { fromDbDate } from "@/domain/local-date";
import {
  renderBookingEmail,
  type BookingEmailContext,
  type BookingNotificationKind,
  type EmailLocale,
} from "./templates";

export type { BookingNotificationKind } from "./templates";

export interface BookingNotifier {
  notify(kind: BookingNotificationKind, bookingId: string): Promise<void>;
}

type Recipient = "guest" | "host" | "admin";

const RECIPIENTS: Record<BookingNotificationKind, Recipient[]> = {
  BOOKING_REQUESTED: ["host"],
  BOOKING_APPROVED: ["guest"],
  BOOKING_DECLINED: ["guest"],
  PAYMENT_REMINDER: ["guest"],
  BOOKING_CONFIRMED: ["guest", "host"],
  BOOKING_EXPIRED: ["guest", "host"],
  LATE_PAYMENT_REFUNDED: ["guest", "admin"],
};

function toLocale(v: string | null | undefined): EmailLocale {
  return v === "ko" ? "ko" : "en";
}

/** Parses ADMIN_EMAILS the way src/server/auth/admin.ts does (comma-separated, trimmed, lowercase). */
export function parseAdminEmails(env: string | undefined): string[] {
  return (env ?? "").split(",").map((e) => e.trim().toLowerCase()).filter((e) => e !== "");
}

/** Production factory: app URL and admin list from the environment. */
export function createEmailNotifierFromEnv(db: PrismaClient, sender: EmailSender): BookingNotifier {
  return createEmailNotifier(db, sender, {
    appUrl: (process.env.NEXT_PUBLIC_APP_URL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, ""),
    adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS),
  });
}

export function createEmailNotifier(
  db: PrismaClient,
  sender: EmailSender,
  opts: { appUrl: string; adminEmails: string[] },
): BookingNotifier {
  const appUrl = opts.appUrl.replace(/\/$/, "");

  return {
    async notify(kind, bookingId) {
      try {
        const booking = await db.booking.findUnique({
          where: { id: bookingId },
          include: {
            guest: true,
            room: { include: { property: { include: { host: { include: { user: true } } } } } },
          },
        });
        if (!booking) {
          console.error(`[notifier] booking ${bookingId} not found for ${kind}`);
          return;
        }
        const snapshot = booking.priceSnapshot as { totalKrw?: number } | null;
        const base = {
          propertyTitle: booking.room.property.title,
          roomName: booking.room.name,
          checkIn: fromDbDate(booking.checkIn),
          checkOut: fromDbDate(booking.checkOut),
          totalKrw: snapshot?.totalKrw ?? 0,
          deadline:
            (kind === "BOOKING_REQUESTED" ? booking.hostResponseDeadline : booking.paymentDeadline) ??
            undefined,
        };
        const hostUser = booking.room.property.host.user;

        type Target = { recipient: Recipient; email: string; userId?: string; locale: EmailLocale; url: string };
        const targets: Target[] = [];
        for (const r of RECIPIENTS[kind]) {
          if (r === "guest") {
            const locale = toLocale(booking.guest.locale);
            targets.push({
              recipient: r, email: booking.guest.email, userId: booking.guest.id, locale,
              url: `${appUrl}/${locale}/bookings/${booking.id}`,
            });
          } else if (r === "host") {
            const locale = toLocale(hostUser.locale);
            const path = kind === "BOOKING_REQUESTED" ? "host/requests" : "host/tenants";
            targets.push({
              recipient: r, email: hostUser.email, userId: hostUser.id, locale,
              url: `${appUrl}/${locale}/${path}`,
            });
          } else {
            for (const email of opts.adminEmails) {
              targets.push({
                recipient: r, email, locale: "en", url: `${appUrl}/en/bookings/${booking.id}`,
              });
            }
          }
        }

        for (const t of targets) {
          try {
            const ctx: BookingEmailContext = { ...base, recipient: t.recipient, bookingUrl: t.url };
            const { subject, html, text } = renderBookingEmail(kind, t.locale, ctx);
            await sender.send({ to: t.email, subject, html, text, kind, userId: t.userId, bookingId });
          } catch (e) {
            console.error(`[notifier] failed to send ${kind} to ${t.recipient}`, e);
          }
        }
      } catch (e) {
        console.error(`[notifier] ${kind} for booking ${bookingId} failed`, e);
      }
    },
  };
}

/** Test double: records every notify call instead of sending. */
export function createRecordingNotifier(): BookingNotifier & {
  calls: { kind: BookingNotificationKind; bookingId: string }[];
} {
  const calls: { kind: BookingNotificationKind; bookingId: string }[] = [];
  return {
    calls,
    async notify(kind, bookingId) {
      calls.push({ kind, bookingId });
    },
  };
}
