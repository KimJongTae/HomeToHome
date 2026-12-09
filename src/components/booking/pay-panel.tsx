"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { PayPalButtons, PayPalScriptProvider } from "@paypal/react-paypal-js";
import {
  captureOrderAction,
  createOrderAction,
  type CaptureOrderResult,
} from "@/app/[locale]/bookings/actions";
import { Button } from "@/components/ui/button";

type CaptureOutcome = NonNullable<CaptureOrderResult["outcome"]>;

type Notice = { kind: "error"; code: string } | { kind: "outcome"; outcome: CaptureOutcome };

/**
 * Payment panel for an AWAITING_PAYMENT booking. Amounts are display-only: the server
 * always charges from the booking's price snapshot.
 */
export function PayPanel({
  bookingId,
  provider,
  paypalClientId,
  totalText,
  usdText,
}: {
  bookingId: string;
  provider: "paypal" | "fake";
  paypalClientId: string | null;
  totalText: string;
  /** Formatted estimate such as "1,700.00", or null when no rate is available. */
  usdText: string | null;
}) {
  const t = useTranslations("booking.pay");
  const tErr = useTranslations("booking.errors");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, startTransition] = useTransition();

  async function createOrder(): Promise<string> {
    setNotice(null);
    const res = await createOrderAction(bookingId);
    if (!res.orderId) {
      setNotice({ kind: "error", code: res.error ?? "UNKNOWN" });
      throw new Error(res.error ?? "UNKNOWN");
    }
    return res.orderId;
  }

  async function capture(orderId: string): Promise<void> {
    const res = await captureOrderAction(orderId);
    setNotice(res.outcome ? { kind: "outcome", outcome: res.outcome } : { kind: "error", code: res.error ?? "UNKNOWN" });
  }

  const payFake = () =>
    startTransition(async () => {
      try {
        await capture(await createOrder());
      } catch {
        // createOrder already set the notice
      }
    });

  const good = notice?.kind === "outcome" && (notice.outcome === "CONFIRMED" || notice.outcome === "ALREADY_CONFIRMED");

  return (
    <section data-testid="pay-panel" className="flex flex-col gap-3 rounded-md border p-4">
      <h2 className="text-lg font-semibold">{t("heading")}</h2>
      <p className="text-sm">
        <span className="font-medium">{t("total")}:</span>{" "}
        <span className="font-semibold">{totalText}</span>
        {usdText && <span className="ml-2 text-muted-foreground">{t("usdEstimate", { usd: usdText })}</span>}
      </p>
      <p className="text-sm text-muted-foreground">{usdText ? t("usdNote") : t("usdUnavailable")}</p>
      <p className="text-sm">{t("deposit")}</p>

      {provider === "paypal" && paypalClientId ? (
        <PayPalScriptProvider options={{ clientId: paypalClientId, currency: "USD", intent: "capture" }}>
          <PayPalButtons
            style={{ layout: "vertical" }}
            disabled={pending}
            createOrder={createOrder}
            onApprove={async (data) => {
              await capture(data.orderID);
            }}
            onError={() => setNotice((n) => n ?? { kind: "error", code: "UNKNOWN" })}
          />
        </PayPalScriptProvider>
      ) : (
        <Button type="button" onClick={payFake} disabled={pending} className="self-start">
          {pending ? t("paying") : t("fakeButton")}
        </Button>
      )}

      {notice && (
        <p role={good ? "status" : "alert"} className={good ? "text-sm" : "text-sm text-destructive"}>
          {notice.kind === "outcome" ? t(`outcomes.${notice.outcome}`) : tErr(notice.code)}
        </p>
      )}
    </section>
  );
}
