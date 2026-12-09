"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import type { HostActionState } from "@/app/[locale]/host/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ActionError, fieldInvalid, selectClass } from "./action-error";

export type RoomFormDefaults = {
  name: string;
  type: "PRIVATE" | "SHARED" | "STUDIO";
  monthlyRentKrw: string;
  depositKrw: string;
  availableFrom: string;
  maxOccupants: string;
};

export const EMPTY_ROOM: RoomFormDefaults = {
  name: "",
  type: "PRIVATE",
  monthlyRentKrw: "",
  depositKrw: "",
  availableFrom: "",
  maxOccupants: "1",
};

const TYPES = ["PRIVATE", "SHARED", "STUDIO"] as const;

export function RoomForm({
  action,
  defaults = EMPTY_ROOM,
}: {
  action: (prev: HostActionState, formData: FormData) => Promise<HostActionState>;
  defaults?: RoomFormDefaults;
}) {
  const t = useTranslations("host.room");
  const tc = useTranslations("host.common");
  const [state, formAction, pending] = useActionState<HostActionState, FormData>(action, {});
  // After a failed submit React resets uncontrolled fields, so show what was submitted.
  const v = (name: string, fallback: string) => state.values?.[name] ?? fallback;

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">{t("name")}</Label>
        <Input id="name" name="name" defaultValue={v("name", defaults.name)} required maxLength={50}
          aria-invalid={fieldInvalid(state, "name")} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="type">{t("type")}</Label>
        <select id="type" name="type" defaultValue={v("type", defaults.type)} className={selectClass}>
          {TYPES.map((x) => (
            <option key={x} value={x}>{t(`types.${x}`)}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="monthlyRentKrw">{t("monthlyRent")}</Label>
        <Input id="monthlyRentKrw" name="monthlyRentKrw" type="number" step={1} min={100000}
          max={20000000} defaultValue={v("monthlyRentKrw", defaults.monthlyRentKrw)} required
          aria-invalid={fieldInvalid(state, "monthlyRentKrw")} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="depositKrw">{t("deposit")}</Label>
        <Input id="depositKrw" name="depositKrw" type="number" step={1} min={0} max={100000000}
          defaultValue={v("depositKrw", defaults.depositKrw)} required aria-invalid={fieldInvalid(state, "depositKrw")} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="availableFrom">{t("availableFrom")}</Label>
        <Input id="availableFrom" name="availableFrom" type="date" defaultValue={v("availableFrom", defaults.availableFrom)}
          required aria-invalid={fieldInvalid(state, "availableFrom")} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="maxOccupants">{t("maxOccupants")}</Label>
        <Input id="maxOccupants" name="maxOccupants" type="number" step={1} min={1} max={10}
          defaultValue={v("maxOccupants", defaults.maxOccupants)} required aria-invalid={fieldInvalid(state, "maxOccupants")} />
      </div>
      <Button type="submit" disabled={pending}>{pending ? tc("saving") : t("save")}</Button>
      {state.ok && <p role="status" className="text-sm">{tc("saved")}</p>}
      <ActionError state={state} />
    </form>
  );
}
