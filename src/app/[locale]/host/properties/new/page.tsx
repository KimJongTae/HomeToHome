import { Suspense } from "react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { createPropertyAction } from "@/app/[locale]/host/actions";
import { PropertyForm } from "@/components/host/property-form";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { requireHostPage } from "@/server/host/require-host-page";

export default async function NewPropertyPage({ params }: PageProps<"/[locale]/host/properties/new">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("host.property");

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-8">
      <Link href="/host/properties" className="text-sm underline">{t("backToList")}</Link>
      <h1 className="text-xl font-semibold">{t("newTitle")}</h1>
      <Suspense>
        <NewPropertyContent locale={locale} />
      </Suspense>
    </main>
  );
}

async function NewPropertyContent({ locale }: { locale: string }) {
  await requireHostPage(locale);
  return (
    <PropertyForm
      action={createPropertyAction}
      mapsKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || undefined}
    />
  );
}
