import "server-only";
import type { CaptureResult, PaymentProvider, WebhookCapture } from "./provider";

export type PayPalEnv = Partial<Record<string, string | undefined>>;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export class PayPalError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly paypalName: string | null,
    readonly debugId: string | null,
    readonly issues: string[],
  ) {
    super(`PayPal request failed: HTTP ${httpStatus} ${paypalName ?? ""} debug_id=${debugId ?? ""}`.trim());
  }
}

function mapStatus(s: unknown): CaptureResult["status"] {
  if (s === "COMPLETED") return "COMPLETED";
  if (s === "PENDING") return "PENDING";
  if (s === "DECLINED") return "DECLINED";
  return "OTHER";
}

function toCaptureResult(body: Json): CaptureResult {
  const cap = body?.purchase_units?.[0]?.payments?.captures?.[0];
  if (!cap) return { status: "OTHER", captureId: null, currency: null, value: null, raw: body };
  return {
    status: mapStatus(cap.status),
    captureId: cap.id ?? null,
    currency: cap.amount?.currency_code ?? null,
    value: cap.amount?.value ?? null,
    raw: body,
  };
}

export function createPayPalProvider(env: PayPalEnv, fetchImpl: typeof fetch = fetch): PaymentProvider {
  const base = env.PAYPAL_ENV === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
  let token: { value: string; expiresAt: number } | undefined;

  async function getToken(): Promise<string> {
    if (token && Date.now() < token.expiresAt - 60_000) return token.value;
    const basic = Buffer.from(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`).toString("base64");
    const res = await fetchImpl(`${base}/v1/oauth2/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as Json;
    if (!res.ok || typeof body.access_token !== "string") {
      throw new PayPalError(res.status, body.error ?? body.name ?? null, body.debug_id ?? null, []);
    }
    token = { value: body.access_token, expiresAt: Date.now() + Number(body.expires_in ?? 0) * 1000 };
    return token.value;
  }

  async function call(method: string, path: string, opts: { body?: unknown; requestId?: string } = {}) {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${await getToken()}`,
      "Content-Type": "application/json",
    };
    if (opts.requestId) headers["PayPal-Request-Id"] = opts.requestId;
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as Json;
    if (!res.ok) {
      const issues = Array.isArray(body.details) ? body.details.map((d: Json) => String(d?.issue ?? "")) : [];
      throw new PayPalError(res.status, body.name ?? null, body.debug_id ?? null, issues);
    }
    return body;
  }

  return {
    name: "paypal",

    async createOrder({ paymentId, bookingId, usdValue }) {
      const body = await call("POST", "/v2/checkout/orders", {
        requestId: `order-${paymentId}`,
        body: {
          intent: "CAPTURE",
          purchase_units: [
            {
              reference_id: bookingId,
              custom_id: paymentId,
              amount: { currency_code: "USD", value: usdValue },
            },
          ],
        },
      });
      return { orderId: String(body.id) };
    },

    async captureOrder({ orderId, paymentId }) {
      const id = encodeURIComponent(orderId);
      try {
        const body = await call("POST", `/v2/checkout/orders/${id}/capture`, { requestId: paymentId, body: {} });
        return toCaptureResult(body);
      } catch (e) {
        if (e instanceof PayPalError && e.httpStatus === 422 && e.issues.includes("ORDER_ALREADY_CAPTURED")) {
          return toCaptureResult(await call("GET", `/v2/checkout/orders/${id}`));
        }
        throw e;
      }
    },

    async refundCapture({ captureId, usdValue, refundKey }) {
      const body = await call("POST", `/v2/payments/captures/${encodeURIComponent(captureId)}/refund`, {
        requestId: refundKey,
        body: { amount: { currency_code: "USD", value: usdValue } },
      });
      return { refundId: String(body.id), status: String(body.status ?? "") };
    },

    async verifyWebhook(headers, rawBody): Promise<WebhookCapture | null> {
      if (!env.PAYPAL_WEBHOOK_ID) return null;
      let event: Json;
      try {
        event = JSON.parse(rawBody);
      } catch {
        return null;
      }
      if (!event || typeof event !== "object") return null;
      let result: Json;
      try {
        result = await call("POST", "/v1/notifications/verify-webhook-signature", {
          body: {
            auth_algo: headers.get("paypal-auth-algo"),
            cert_url: headers.get("paypal-cert-url"),
            transmission_id: headers.get("paypal-transmission-id"),
            transmission_sig: headers.get("paypal-transmission-sig"),
            transmission_time: headers.get("paypal-transmission-time"),
            webhook_id: env.PAYPAL_WEBHOOK_ID,
            webhook_event: event,
          },
        });
      } catch {
        return null;
      }
      if (result.verification_status !== "SUCCESS") return null;
      const r = event.resource ?? {};
      return {
        eventId: String(event.id ?? ""),
        eventType: String(event.event_type ?? ""),
        orderId: r.supplementary_data?.related_ids?.order_id ?? null,
        captureId: r.id ?? null,
        currency: r.amount?.currency_code ?? null,
        value: r.amount?.value ?? null,
        raw: event,
      };
    },
  };
}
