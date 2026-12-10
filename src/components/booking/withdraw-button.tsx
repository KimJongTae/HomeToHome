"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { withdrawBookingAction, type BookingActionState } from "@/app/[locale]/bookings/actions";
import { Button } from "@/components/ui/button";

export function WithdrawButton({ bookingId }: { bookingId: string }) {
  const t = useTranslations("booking.detail");
  const tErr = useTranslations("booking.errors");
  const [state, action, pending] = useActionState<BookingActionState, FormData>(
    withdrawBookingAction.bind(null, bookingId),
    {},
  );
  return (
    <form action={action} className="flex flex-col gap-2">
      <Button type="submit" variant="outline" disabled={pending} className="self-start">
        {pending ? t("withdrawing") : t("withdraw")}
      </Button>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">{tErr(state.error)}</p>
      )}
    </form>
  );
}
