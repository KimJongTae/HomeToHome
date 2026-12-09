"use client";

import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

export function LocaleSwitcher() {
  const t = useTranslations("header");
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const router = useRouter();
  const target = routing.locales.find((l) => l !== locale) ?? locale;

  function switchLocale() {
    // Keep the current path and query string; only the locale changes.
    const query = window.location.search;
    router.replace(`${pathname}${query}`, { locale: target });
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      lang={target}
      onClick={switchLocale}
      aria-label={t("switchLanguageLabel")}
    >
      {t("switchLanguage")}
    </Button>
  );
}
