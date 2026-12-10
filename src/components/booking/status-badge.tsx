import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { BookingStatus } from "@/domain/booking-state";

const VARIANT: Record<BookingStatus, "default" | "secondary" | "outline" | "destructive"> = {
  REQUESTED: "outline",
  AWAITING_PAYMENT: "default",
  CONFIRMED: "default",
  DECLINED: "destructive",
  EXPIRED_NO_RESPONSE: "secondary",
  EXPIRED_UNPAID: "secondary",
  CANCELLED: "secondary",
  COMPLETED: "secondary",
};

/** Effective (lazily expired) booking status, translated. */
export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  const t = useTranslations("booking.status");
  return (
    <Badge variant={VARIANT[status]} data-testid="booking-status">
      {t(status)}
    </Badge>
  );
}
