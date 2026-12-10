import "server-only";
import { createFakeProvider } from "./fake-provider";
import { createPayPalProvider } from "./paypal-provider";

export type CaptureResult = {
  status: "COMPLETED" | "PENDING" | "DECLINED" | "OTHER";
  captureId: string | null;
  currency: string | null;
  value: string | null;
  raw: unknown;
};

export type WebhookCapture = {
  eventId: string;
  eventType: string;
  orderId: string | null;
  captureId: string | null;
  currency: string | null;
  value: string | null;
  raw: unknown;
};

export interface PaymentProvider {
  name: "paypal" | "fake";
  createOrder(input: { paymentId: string; bookingId: string; usdValue: string }): Promise<{ orderId: string }>;
  captureOrder(input: { orderId: string; paymentId: string }): Promise<CaptureResult>;
  refundCapture(input: { captureId: string; usdValue: string; refundKey: string }): Promise<{ refundId: string; status: string }>;
  /** Returns null when the signature cannot be verified. */
  verifyWebhook(headers: Headers, rawBody: string): Promise<WebhookCapture | null>;
}

let cached: PaymentProvider | undefined;

export function getPaymentProvider(): PaymentProvider {
  if (cached) return cached;
  const { PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET } = process.env;
  if (PAYPAL_CLIENT_ID && PAYPAL_CLIENT_SECRET) {
    cached = createPayPalProvider(process.env);
  } else if (process.env.NODE_ENV === "production") {
    throw new Error("PayPal credentials are not configured (PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET)");
  } else {
    cached = createFakeProvider();
  }
  return cached;
}
