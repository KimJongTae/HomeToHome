"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import {
  reviewPropertyAction,
  type AdminActionState,
} from "@/app/[locale]/admin/actions";
import { Button } from "@/components/ui/button";

export function ReviewForm({
  propertyId,
  updatedAt,
  maxNote,
}: {
  propertyId: string;
  /** ISO timestamp of the property as rendered; the server rejects a stale decision. */
  updatedAt: string;
  maxNote: number;
}) {
  const t = useTranslations("admin");
  const [state, action, pending] = useActionState<AdminActionState, FormData>(
    reviewPropertyAction.bind(null, propertyId),
    {},
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="updatedAt" value={updatedAt} />
      <label htmlFor="note" className="text-sm font-medium">{t("detail.note")}</label>
      <textarea
        id="note"
        name="note"
        rows={4}
        maxLength={maxNote}
        defaultValue={state.note ?? ""}
        placeholder={t("detail.notePlaceholder")}
        className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs"
      />
      {state.error && (
        <p role="alert" className="text-sm text-destructive">{t(`errors.${state.error}`)}</p>
      )}
      <div className="flex gap-2">
        <Button type="submit" name="decision" value="APPROVE" disabled={pending}>
          {t("detail.approve")}
        </Button>
        <Button type="submit" name="decision" value="REJECT" variant="destructive" disabled={pending}>
          {t("detail.reject")}
        </Button>
      </div>
    </form>
  );
}
