"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import {
  setPropertyHiddenAction,
  submitPropertyAction,
  type HostActionState,
} from "@/app/[locale]/host/actions";
import { Button } from "@/components/ui/button";
import { ActionError } from "./action-error";

/** Submit-for-review / hide / unhide controls, depending on the property's status. */
export function PropertyStatusActions({
  propertyId,
  status,
}: {
  propertyId: string;
  status: "DRAFT" | "PENDING_REVIEW" | "PUBLISHED" | "REJECTED" | "HIDDEN";
}) {
  const t = useTranslations("host.property");
  const [submitState, submit, submitting] = useActionState<HostActionState>(
    submitPropertyAction.bind(null, propertyId),
    {},
  );
  const [hideState, hide, hiding] = useActionState<HostActionState>(
    setPropertyHiddenAction.bind(null, propertyId, true),
    {},
  );
  const [showState, show, showing] = useActionState<HostActionState>(
    setPropertyHiddenAction.bind(null, propertyId, false),
    {},
  );

  return (
    <div className="flex flex-col gap-2">
      {(status === "DRAFT" || status === "REJECTED") && (
        <form action={submit}>
          <Button type="submit" disabled={submitting}>{t("submit")}</Button>
        </form>
      )}
      {status === "PUBLISHED" && (
        <form action={hide}>
          <Button type="submit" variant="outline" disabled={hiding}>{t("hide")}</Button>
        </form>
      )}
      {status === "HIDDEN" && (
        <form action={show}>
          <Button type="submit" variant="outline" disabled={showing}>{t("unhide")}</Button>
        </form>
      )}
      <ActionError state={submitState} />
      <ActionError state={hideState} />
      <ActionError state={showState} />
    </div>
  );
}
