import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { routing } from "@/i18n/routing";

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const t = await getTranslations("home");

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 p-8">
      <h1 className="text-3xl font-semibold tracking-tight">{t("title")}</h1>
      {/* Plain GET form to /[locale]/search. The district select is added in Task 9. */}
      <form
        action={`/${locale}/search`}
        method="get"
        className="flex w-full max-w-xl flex-col gap-4 sm:flex-row sm:items-end"
      >
        <div className="flex flex-1 flex-col gap-2">
          <Label htmlFor="checkIn">{t("checkIn")}</Label>
          <Input id="checkIn" name="checkIn" type="date" required />
        </div>
        <div className="flex flex-1 flex-col gap-2">
          <Label htmlFor="checkOut">{t("checkOut")}</Label>
          <Input id="checkOut" name="checkOut" type="date" required />
        </div>
        <Button type="submit">{t("submit")}</Button>
      </form>
    </main>
  );
}
