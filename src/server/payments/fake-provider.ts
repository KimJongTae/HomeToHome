import "server-only";
import { randomUUID } from "node:crypto";
import type { CaptureResult, PaymentProvider } from "./provider";

type FakeOrder = { usdValue: string; captureId: string };

declare global {
  var __h2hFakeOrders: Map<string, FakeOrder> | undefined;
}

// On globalThis so the store survives Next dev hot-reload and is shared between server actions.
function orders(): Map<string, FakeOrder> {
  return (globalThis.__h2hFakeOrders ??= new Map());
}

export type FakeProviderOptions = {
  captureOverride?: (order: { orderId: string; usdValue: string }) => Partial<CaptureResult>;
};

export type FakeProvider = PaymentProvider & {
  refunds: { captureId: string; usdValue: string; refundKey: string }[];
};

export function createFakeProvider(options: FakeProviderOptions = {}): FakeProvider {
  const refunds: FakeProvider["refunds"] = [];
  return {
    name: "fake",
    refunds,
    async createOrder({ usdValue }) {
      const orderId = `FAKE-${randomUUID()}`;
      orders().set(orderId, { usdValue, captureId: `FAKE-C-${randomUUID()}` });
      return { orderId };
    },
    async captureOrder({ orderId }) {
      const order = orders().get(orderId);
      if (!order) throw new Error(`Unknown fake order ${orderId}`);
      const base: CaptureResult = {
        status: "COMPLETED",
        captureId: order.captureId,
        currency: "USD",
        value: order.usdValue,
        raw: { fake: true, orderId },
      };
      return { ...base, ...options.captureOverride?.({ orderId, usdValue: order.usdValue }) };
    },
    async refundCapture({ captureId, usdValue, refundKey }) {
      refunds.push({ captureId, usdValue, refundKey });
      return { refundId: `FAKE-R-${randomUUID()}`, status: "COMPLETED" };
    },
    async verifyWebhook() {
      return null;
    },
  };
}
