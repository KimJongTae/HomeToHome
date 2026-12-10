import { describe, expect, it, vi } from "vitest";
import { createPayPalProvider } from "./paypal-provider";

type Call = { url: string; init: RequestInit };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function setup(handler: (url: string, init: RequestInit) => Response, envExtra: Record<string, string> = {}) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    if (url.endsWith("/v1/oauth2/token")) return json({ access_token: "TOK", expires_in: 3600 });
    return handler(url, init ?? {});
  }) as unknown as typeof fetch;
  const p = createPayPalProvider(
    { PAYPAL_CLIENT_ID: "id", PAYPAL_CLIENT_SECRET: "sec", PAYPAL_WEBHOOK_ID: "WH", ...envExtra },
    fetchImpl,
  );
  return { p, calls };
}
const hdr = (c: Call, k: string) => new Headers(c.init.headers).get(k);
const captureBody = (status: string) => ({
  id: "O1",
  purchase_units: [{ payments: { captures: [{ id: "CAP1", status, amount: { currency_code: "USD", value: "1700.00" } }] } }],
});

describe("paypal provider", () => {
  it("reuses the token and builds the order body", async () => {
    const { p, calls } = setup(() => json({ id: "O1" }, 201));
    await p.createOrder({ paymentId: "pay1", bookingId: "bk1", usdValue: "1700.00" });
    await p.createOrder({ paymentId: "pay2", bookingId: "bk1", usdValue: "1700.00" });
    expect(calls.filter((c) => c.url.endsWith("/v1/oauth2/token"))).toHaveLength(1);
    const order = calls.find((c) => c.url.endsWith("/v2/checkout/orders"))!;
    expect(order.url.startsWith("https://api-m.sandbox.paypal.com")).toBe(true);
    const body = JSON.parse(String(order.init.body));
    expect(body.intent).toBe("CAPTURE");
    expect(body.purchase_units[0]).toMatchObject({
      reference_id: "bk1",
      custom_id: "pay1",
      amount: { currency_code: "USD", value: "1700.00" },
    });
  });
  it("uses the live host when PAYPAL_ENV=live", async () => {
    const { p, calls } = setup(() => json({ id: "O1" }), { PAYPAL_ENV: "live" });
    await p.createOrder({ paymentId: "a", bookingId: "b", usdValue: "1.00" });
    expect(calls[0]!.url.startsWith("https://api-m.paypal.com/")).toBe(true);
  });
  it("captures and maps result with request id", async () => {
    const { p, calls } = setup(() => json(captureBody("COMPLETED"), 201));
    const r = await p.captureOrder({ orderId: "O1", paymentId: "pay1" });
    expect(r).toMatchObject({ status: "COMPLETED", captureId: "CAP1", currency: "USD", value: "1700.00" });
    const c = calls.find((x) => x.url.endsWith("/v2/checkout/orders/O1/capture"))!;
    expect(hdr(c, "PayPal-Request-Id")).toBe("pay1");
  });
  it("maps PENDING", async () => {
    const { p } = setup(() => json(captureBody("PENDING"), 201));
    expect((await p.captureOrder({ orderId: "O1", paymentId: "p" })).status).toBe("PENDING");
  });
  it("re-fetches on ORDER_ALREADY_CAPTURED", async () => {
    const { p, calls } = setup((_url, init) =>
      init.method === "GET"
        ? json(captureBody("COMPLETED"))
        : json({ name: "UNPROCESSABLE_ENTITY", details: [{ issue: "ORDER_ALREADY_CAPTURED" }] }, 422),
    );
    const r = await p.captureOrder({ orderId: "O1", paymentId: "p" });
    expect(r.captureId).toBe("CAP1");
    expect(calls.some((c) => c.init.method === "GET" && c.url.endsWith("/v2/checkout/orders/O1"))).toBe(true);
  });
  it("throws without leaking secrets on other errors", async () => {
    const { p } = setup(() => json({ name: "INTERNAL", debug_id: "dbg1" }, 500));
    const err = await p.captureOrder({ orderId: "O1", paymentId: "p" }).catch((e: Error) => e);
    expect(String((err as Error).message)).toContain("500");
    expect(String((err as Error).message)).toContain("dbg1");
    expect(String((err as Error).message)).not.toContain("sec");
  });
  it("refunds with body and request id", async () => {
    const { p, calls } = setup(() => json({ id: "R1", status: "COMPLETED" }, 201));
    const r = await p.refundCapture({ captureId: "CAP1", usdValue: "10.00", refundKey: "rk" });
    expect(r).toEqual({ refundId: "R1", status: "COMPLETED" });
    const c = calls.find((x) => x.url.endsWith("/v2/payments/captures/CAP1/refund"))!;
    expect(JSON.parse(String(c.init.body))).toEqual({ amount: { currency_code: "USD", value: "10.00" } });
    expect(hdr(c, "PayPal-Request-Id")).toBe("rk");
  });

  const wh = new Headers({
    "paypal-transmission-id": "T",
    "paypal-transmission-time": "2026-01-01T00:00:00Z",
    "paypal-transmission-sig": "S",
    "paypal-cert-url": "https://api.paypal.com/cert",
    "paypal-auth-algo": "SHA256withRSA",
  });
  const event = {
    id: "EV1",
    event_type: "PAYMENT.CAPTURE.COMPLETED",
    resource: {
      id: "CAP1",
      status: "COMPLETED",
      amount: { currency_code: "USD", value: "1700.00" },
      supplementary_data: { related_ids: { order_id: "O1" } },
    },
  };
  it("webhook SUCCESS extracts fields", async () => {
    const { p, calls } = setup(() => json({ verification_status: "SUCCESS" }));
    const r = await p.verifyWebhook(wh, JSON.stringify(event));
    expect(r).toMatchObject({
      eventId: "EV1",
      eventType: "PAYMENT.CAPTURE.COMPLETED",
      captureId: "CAP1",
      orderId: "O1",
      currency: "USD",
      value: "1700.00",
    });
    const v = calls.find((c) => c.url.endsWith("/v1/notifications/verify-webhook-signature"))!;
    const b = JSON.parse(String(v.init.body));
    expect(b.webhook_id).toBe("WH");
    expect(b.transmission_id).toBe("T");
    expect(b.webhook_event.id).toBe("EV1");
  });
  it("webhook FAILURE -> null", async () => {
    const { p } = setup(() => json({ verification_status: "FAILURE" }));
    expect(await p.verifyWebhook(wh, JSON.stringify(event))).toBeNull();
  });
  it("webhook without PAYPAL_WEBHOOK_ID -> null", async () => {
    const { p } = setup(() => json({ verification_status: "SUCCESS" }), { PAYPAL_WEBHOOK_ID: "" });
    expect(await p.verifyWebhook(wh, JSON.stringify(event))).toBeNull();
  });
  it("webhook with invalid JSON -> null", async () => {
    const { p } = setup(() => json({ verification_status: "SUCCESS" }));
    expect(await p.verifyWebhook(wh, "not json")).toBeNull();
  });
});
