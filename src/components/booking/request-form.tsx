"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { requestBookingAction, type BookingActionState } from "@/app/[locale]/bookings/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

/**
 * Booking request controls under the price preview. Dates and room come from the preview;
 * anonymous users are redirected to sign-in by the action.
 */
export function RequestForm({
  propertyId,
  roomId,
  checkIn,
  checkOut,
  maxOccupants,
}: {
  propertyId: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
  maxOccupants: number;
}) {
  const t = useTranslations("booking.request");
  const tErr = useTranslations("booking.errors");
  const [state, action, pending] = useActionState<BookingActionState, FormData>(requestBookingAction, {});
  // Controlled so React's post-action form reset does not clear them.
  const [occupants, setOccupants] = useState(1);
  const [accepted, setAccepted] = useState(false);
  const max = Math.max(1, maxOccupants);
  const shownOccupants = Math.min(occupants, max);

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="roomId" value={roomId} />
      <input type="hidden" name="checkIn" value={checkIn} />
      <input type="hidden" name="checkOut" value={checkOut} />

      <div className="flex max-w-40 flex-col gap-2">
        <Label htmlFor="request-occupants">{t("occupants")}</Label>
        <select
          id="request-occupants"
          name="occupants"
          value={shownOccupants}
          onChange={(e) => setOccupants(Number(e.target.value))}
          className={selectClass}
        >
          {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </div>

      <div className="flex items-start gap-2 text-sm">
        <input
          id="request-terms"
          name="termsAccepted"
          type="checkbox"
          checked={accepted}
          onChange={(e) => setAccepted(e.target.checked)}
          className="mt-0.5 size-4"
        />
        <label htmlFor="request-terms">{t("terms")}</label>
      </div>
      <p className="flex flex-wrap gap-3 text-sm">
        <Link href="/legal/terms" target="_blank" className="underline">{t("termsLink")}</Link>
        <Link href="/legal/refund-policy" target="_blank" className="underline">{t("refundLink")}</Link>
        <Link href="/legal/privacy" target="_blank" className="underline">{t("privacyLink")}</Link>
      </p>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">{tErr(state.error)}</p>
      )}
      <div className="flex flex-col gap-1">
        <Button type="submit" disabled={pending} className="self-start">
          {pending ? t("submitting") : t("submit")}
        </Button>
        <span className="text-sm text-muted-foreground">{t("hint")}</span>
      </div>
    </form>
  );
}
