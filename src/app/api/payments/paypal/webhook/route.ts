import { prisma } from "@/server/db";
import { getEmailSender } from "@/server/email/sender";
import { createEmailNotifierFromEnv } from "@/server/notifications/notifier";
import { getFxSource } from "@/server/payments/fx";
import { handlePayPalWebhook } from "@/server/payments/payment-service";
import { getPaymentProvider } from "@/server/payments/provider";

// POST Route Handlers are never prerendered or cached (Cache Components only prerenders GET).
export async function POST(req: Request) {
  // Raw body as sent: the signature is verified over the original payload.
  const rawBody = await req.text();
  const deps = {
    provider: getPaymentProvider(),
    fx: getFxSource(),
    notifier: createEmailNotifierFromEnv(prisma, getEmailSender(prisma)),
  };
  const { status } = await handlePayPalWebhook(prisma, req.headers, rawBody, new Date(), deps);
  return new Response(null, { status });
}
