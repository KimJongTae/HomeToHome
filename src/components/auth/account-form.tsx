"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { authClient } from "@/lib/auth-client";

type Status = "idle" | "saving" | "saved" | "error";

export function AccountForm({
  email,
  name,
  locale,
}: {
  email: string;
  name: string;
  locale: string;
}) {
  const t = useTranslations("account");
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<Status>("idle");
  const localeLabels: Record<Locale, string> = { en: t("localeEn"), ko: t("localeKo") };

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const nextName = String(form.get("name") ?? "").trim();
    const nextLocale = String(form.get("locale") ?? locale) as Locale;
    setStatus("saving");
    const { error } = await authClient.updateUser({ name: nextName, locale: nextLocale });
    if (error) {
      setStatus("error");
      return;
    }
    setStatus("saved");
    // Show the site in the newly preferred language; refresh server components (header).
    if (nextLocale !== locale) router.replace(pathname, { locale: nextLocale });
    router.refresh();
  }

  async function signOut() {
    await authClient.signOut();
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">{t("emailLabel")}</Label>
          <Input id="email" value={email} readOnly disabled />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="name">{t("nameLabel")}</Label>
          <Input id="name" name="name" defaultValue={name} maxLength={100} autoComplete="name" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="locale">{t("localeLabel")}</Label>
          <select
            id="locale"
            name="locale"
            defaultValue={locale}
            className="h-9 rounded-md border bg-transparent px-3 text-sm"
          >
            {routing.locales.map((l) => (
              <option key={l} value={l} lang={l}>
                {localeLabels[l]}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={status === "saving"}>
          {status === "saving" ? t("saving") : t("save")}
        </Button>
        {status === "saved" && <p role="status" className="text-sm">{t("saved")}</p>}
        {status === "error" && (
          <p role="alert" className="text-sm text-destructive">{t("error")}</p>
        )}
      </form>
      <Button type="button" variant="outline" onClick={signOut}>
        {t("signOut")}
      </Button>
    </div>
  );
}
