import "server-only";
import { prisma } from "@/server/db";
import { getEmailSender } from "@/server/email/sender";
import { createEmailNotifierFromEnv, type BookingNotifier } from "@/server/notifications/notifier";
import { getFxSource, type FxSource } from "@/server/payments/fx";
import { getPaymentProvider, type PaymentProvider } from "@/server/payments/provider";

export type BookingDeps = { notifier: BookingNotifier; provider: PaymentProvider; fx: FxSource };

/**
 * The single place that builds the real booking/payment dependencies.
 * The notifier's app URL is BETTER_AUTH_URL. `provider` is resolved on first access, so
 * callers that only notify (request, withdraw, cron) never need PayPal credentials.
 */
export function getBookingDeps(): BookingDeps {
  return {
    notifier: createEmailNotifierFromEnv(prisma, getEmailSender(prisma)),
    fx: getFxSource(),
    get provider() {
      return getPaymentProvider();
    },
  };
}
