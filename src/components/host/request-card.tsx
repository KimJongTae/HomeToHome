"use client";

import { useActionState, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import {
  approveBookingAction,
  declineBookingAction,
  type RequestActionState,
} from "@/app/[locale]/host/requests/actions";
import { DeadlineCountdown } from "@/components/booking/deadline-countdown";
import { Button } from "@/components/ui/button";

export type RequestCardData = {
  id: string;
  guestName: string | null;
  guestEmail: string;
  propertyTitle: string;
  roomName: string;
  checkIn: string;
  checkOut: string;
  occupants: number;
  totalKrw: number;
  /** ISO string; null only for legacy rows. */
  hostResponseDeadline: string | null;
};

export function RequestCard({ request: r }: { request: RequestCardData }) {
  const t = useTranslations("host.requests");
  const tErr = useTranslations("host.requests.errors");
  const format = useFormatter();
  const [approveState, approve, approving] = useActionState<RequestActionState, FormData>(
    approveBookingAction.bind(null, r.id),
    {},
  );
  const [declineState, decline, declining] = useActionState<RequestActionState, FormData>(
    declineBookingAction.bind(null, r.id),
    {},
  );
  const busy = approving || declining;
  // Show only the error of the most recently submitted form.
  const [last, setLast] = useState<"approve" | "decline" | null>(null);
  const error = (last === "decline" ? declineState : approveState).error;

  return (
    <li data-testid="request-item" className="flex flex-col gap-3 rounded-md border p-4">
      <div className="flex flex-col gap-1">
        <span className="font-medium">{r.propertyTitle}</span>
        <span className="text-sm text-muted-foreground">
          {r.roomName} · {t("dates", { checkIn: r.checkIn, checkOut: r.checkOut })} ·{" "}
          {t("occupants", { count: r.occupants })}
        </span>
        <span className="text-sm">
          {t("guest")}: {r.guestName ? `${r.guestName} (${r.guestEmail})` : r.guestEmail}
        </span>
        <span className="text-sm">
          {t("total", {
            price: format.number(r.totalKrw, { style: "currency", currency: "KRW", maximumFractionDigits: 0 }),
          })}
        </span>
        {r.hostResponseDeadline && <DeadlineCountdown deadline={r.hostResponseDeadline} />}
      </div>
      <div className="flex gap-2">
        <form
          action={(fd) => {
            setLast("approve");
            approve(fd);
          }}
        >
          <Button type="submit" disabled={busy}>
            {approving ? t("approving") : t("approve")}
          </Button>
        </form>
        <form
          action={(fd) => {
            setLast("decline");
            decline(fd);
          }}
        >
          <Button type="submit" variant="outline" disabled={busy}>
            {declining ? t("declining") : t("decline")}
          </Button>
        </form>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {tErr.has(error) ? tErr(error) : tErr("UNKNOWN")}
        </p>
      )}
    </li>
  );
}
