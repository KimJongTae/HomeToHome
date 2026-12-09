import { describe, expect, it } from "vitest";
import { createFakeProvider } from "./fake-provider";

describe("fake provider", () => {
  it("captures with the created value and is idempotent per order", async () => {
    const p = createFakeProvider();
    const { orderId } = await p.createOrder({ paymentId: "p1", bookingId: "b1", usdValue: "1700.00" });
    expect(orderId).toMatch(/^FAKE-/);
    const a = await p.captureOrder({ orderId, paymentId: "p1" });
    expect(a).toMatchObject({ status: "COMPLETED", currency: "USD", value: "1700.00" });
    const b = await p.captureOrder({ orderId, paymentId: "p1" });
    expect(b.captureId).toBe(a.captureId);
  });
  it("shares orders across instances", async () => {
    const { orderId } = await createFakeProvider().createOrder({ paymentId: "p", bookingId: "b", usdValue: "1.00" });
    expect((await createFakeProvider().captureOrder({ orderId, paymentId: "p" })).status).toBe("COMPLETED");
  });
  it("supports capture override and records refunds", async () => {
    const p = createFakeProvider({ captureOverride: () => ({ status: "DECLINED" }) });
    const { orderId } = await p.createOrder({ paymentId: "p", bookingId: "b", usdValue: "1.00" });
    expect((await p.captureOrder({ orderId, paymentId: "p" })).status).toBe("DECLINED");
    const r = await p.refundCapture({ captureId: "C", usdValue: "1.00", refundKey: "k" });
    expect(r.refundId).toMatch(/^FAKE-R-/);
    expect(r.status).toBe("COMPLETED");
    expect(p.refunds).toEqual([{ captureId: "C", usdValue: "1.00", refundKey: "k" }]);
  });
  it("verifyWebhook is null", async () => {
    expect(await createFakeProvider().verifyWebhook(new Headers(), "{}")).toBeNull();
  });
});
