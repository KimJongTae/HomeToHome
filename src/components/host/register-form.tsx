"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { registerHostAction, type RegisterHostState } from "@/app/[locale]/host/register/actions";

type Defaults = {
  phone: string;
  bankName: string;
  accountNumberMasked: string;
  accountHolder: string;
};

export function RegisterHostForm({ defaults, isHost }: { defaults: Defaults; isHost: boolean }) {
  const t = useTranslations("hostRegister");
  const [state, action, pending] = useActionState<RegisterHostState, FormData>(
    registerHostAction,
    {},
  );
  const invalid = (f: string) => state.fields?.includes(f) || undefined;
  // After a failed submit React resets uncontrolled fields, so show what was submitted.
  // The account number is never echoed: it falls back to the masked default (or empty).
  const v = (name: "phone" | "bankName" | "accountHolder") => state.values?.[name] ?? defaults[name];

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="phone">{t("phone")}</Label>
        <Input id="phone" name="phone" type="tel" defaultValue={v("phone")} required
          minLength={7} maxLength={20} autoComplete="tel" aria-invalid={invalid("phone")} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="bankName">{t("bankName")}</Label>
        <Input id="bankName" name="bankName" defaultValue={v("bankName")} required
          maxLength={50} aria-invalid={invalid("bankName")} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="accountNumber">{t("accountNumber")}</Label>
        <Input id="accountNumber" name="accountNumber" inputMode="numeric" autoComplete="off"
          defaultValue={defaults.accountNumberMasked} required maxLength={30}
          aria-invalid={invalid("accountNumber")} />
        <p className="text-sm text-muted-foreground">
          {isHost ? t("accountNumberHintExisting") : t("accountNumberHint")}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="accountHolder">{t("accountHolder")}</Label>
        <Input id="accountHolder" name="accountHolder" defaultValue={v("accountHolder")}
          required maxLength={50} aria-invalid={invalid("accountHolder")} />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? t("submitting") : isHost ? t("update") : t("submit")}
      </Button>
      {state.error === "invalid" && (
        <p role="alert" className="text-sm text-destructive">{t("invalid")}</p>
      )}
      {state.error === "failed" && (
        <p role="alert" className="text-sm text-destructive">{t("error")}</p>
      )}
    </form>
  );
}
