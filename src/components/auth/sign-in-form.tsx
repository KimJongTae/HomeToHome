"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

type Status = { kind: "idle" } | { kind: "sending" } | { kind: "sent"; email: string } | { kind: "error" };

export function SignInForm({
  next,
  linkError,
  googleEnabled,
}: {
  /** Already validated same-origin path to return to. */
  next: string;
  linkError: boolean;
  googleEnabled: boolean;
}) {
  const t = useTranslations("signIn");
  const locale = useLocale();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const errorCallbackURL = `/${locale}/sign-in?next=${encodeURIComponent(next)}`;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    setStatus({ kind: "sending" });
    const { error } = await authClient.signIn.magicLink({
      email,
      callbackURL: next,
      errorCallbackURL,
    });
    setStatus(error ? { kind: "error" } : { kind: "sent", email });
  }

  async function signInWithGoogle() {
    const { error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: next,
      errorCallbackURL,
    });
    if (error) setStatus({ kind: "error" });
  }

  if (status.kind === "sent") {
    return <p role="status">{t("sent", { email: status.email })}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      {linkError && status.kind === "idle" && (
        <p role="alert" className="text-sm text-destructive">{t("linkError")}</p>
      )}
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <Label htmlFor="email">{t("emailLabel")}</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder={t("emailPlaceholder")}
          required
        />
        <Button type="submit" disabled={status.kind === "sending"}>
          {status.kind === "sending" ? t("sending") : t("submit")}
        </Button>
      </form>
      {status.kind === "error" && (
        <p role="alert" className="text-sm text-destructive">{t("error")}</p>
      )}
      {googleEnabled && (
        <>
          <p className="text-center text-sm text-muted-foreground">{t("or")}</p>
          <Button type="button" variant="outline" onClick={signInWithGoogle}>
            {t("google")}
          </Button>
        </>
      )}
    </div>
  );
}
