import { getBookingDeps } from "@/server/bookings/deps";
import { prisma } from "@/server/db";
import { handlePayPalWebhook } from "@/server/payments/payment-service";

// POST Route Handlers are never prerendered or cached (Cache Components only prerenders GET).
export async function POST(req: Request) {
  // Raw body as sent: the signature is verified over the original payload.
  const rawBody = await req.text();
  const { status } = await handlePayPalWebhook(prisma, req.headers, rawBody, new Date(), getBookingDeps());
  return new Response(null, { status });
}
