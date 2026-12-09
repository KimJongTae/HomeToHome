import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

export type PropertyStatusValue = "DRAFT" | "PENDING_REVIEW" | "PUBLISHED" | "REJECTED" | "HIDDEN";

const VARIANT = {
  DRAFT: "secondary",
  PENDING_REVIEW: "outline",
  PUBLISHED: "default",
  REJECTED: "destructive",
  HIDDEN: "secondary",
} as const;

export function StatusBadge({ status }: { status: PropertyStatusValue }) {
  const t = useTranslations("host.status");
  return (
    <Badge variant={VARIANT[status]} data-testid="property-status">
      {t(status)}
    </Badge>
  );
}
