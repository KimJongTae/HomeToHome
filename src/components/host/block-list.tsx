"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import {
  addBlockAction,
  removeBlockAction,
  type HostActionState,
} from "@/app/[locale]/host/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ActionError, fieldInvalid } from "./action-error";

export type BlockItem = { id: string; startDate: string; endDate: string; reason: string | null };

function RemoveBlock({ blockId }: { blockId: string }) {
  const t = useTranslations("host.blocks");
  const [state, action, pending] = useActionState<HostActionState>(
    removeBlockAction.bind(null, blockId),
    {},
  );
  return (
    <form action={action} className="flex items-center gap-2">
      <Button type="submit" variant="outline" size="sm" disabled={pending}>{t("remove")}</Button>
      <ActionError state={state} />
    </form>
  );
}

export function BlockList({ roomId, blocks }: { roomId: string; blocks: BlockItem[] }) {
  const t = useTranslations("host.blocks");
  const [state, action, pending] = useActionState<HostActionState, FormData>(
    addBlockAction.bind(null, roomId),
    {},
  );

  return (
    <div className="flex flex-col gap-4">
      <ul data-testid="block-list" className="flex flex-col gap-2">
        {blocks.length === 0 && <li className="text-sm text-muted-foreground">{t("empty")}</li>}
        {blocks.map((b) => (
          <li key={b.id} className="flex items-center justify-between gap-2 text-sm">
            <span>
              {b.startDate} – {b.endDate} {t("endExclusive")}
              {b.reason ? ` (${b.reason})` : ""}
            </span>
            <RemoveBlock blockId={b.id} />
          </li>
        ))}
      </ul>
      <form action={action} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="startDate">{t("from")}</Label>
            <Input id="startDate" name="startDate" type="date" required defaultValue={state.values?.startDate}
              aria-invalid={fieldInvalid(state, "startDate")} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="endDate">{t("until")}</Label>
            <Input id="endDate" name="endDate" type="date" required defaultValue={state.values?.endDate}
              aria-invalid={fieldInvalid(state, "endDate")} />
          </div>
        </div>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="reason">{t("reason")}</Label>
          <Input id="reason" name="reason" maxLength={200} defaultValue={state.values?.reason} />
        </div>
        <Button type="submit" disabled={pending}>{t("add")}</Button>
        <ActionError state={state} />
      </form>
    </div>
  );
}
