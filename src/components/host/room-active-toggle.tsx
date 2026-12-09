"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { setRoomActiveAction, type HostActionState } from "@/app/[locale]/host/actions";
import { Button } from "@/components/ui/button";
import { ActionError } from "./action-error";

export function RoomActiveToggle({ roomId, active }: { roomId: string; active: boolean }) {
  const t = useTranslations("host.room");
  const [state, action, pending] = useActionState<HostActionState>(
    setRoomActiveAction.bind(null, roomId, !active),
    {},
  );
  return (
    <form action={action} className="flex items-center gap-3">
      <span className="text-sm" data-testid="room-status">{active ? t("active") : t("inactive")}</span>
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {active ? t("deactivate") : t("activate")}
      </Button>
      <ActionError state={state} />
    </form>
  );
}
