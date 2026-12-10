import { Suspense } from "react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { StatusBadge } from "@/components/host/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { prisma } from "@/server/db";
import { listHostProperties } from "@/server/listings/property-service";
import { requireHostPage } from "@/server/host/require-host-page";

export default async function HostPropertiesPage({ params }: PageProps<"/[locale]/host/properties">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("host.properties");

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-8">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <Link href="/host/properties/new" className={buttonVariants()}>
          {t("new")}
        </Link>
      </div>
      <Suspense>
        <PropertyList locale={locale} />
      </Suspense>
      <div className="flex gap-4 text-sm">
        <Link href="/host/requests" className="underline">
          {t("requestsLink")}
        </Link>
        <Link href="/host/tenants" className="underline">
          {t("tenantsLink")}
        </Link>
        <Link href="/host/register" className="underline">
          {t("editAccount")}
        </Link>
      </div>
    </main>
  );
}

async function PropertyList({ locale }: { locale: string }) {
  const { hostProfileId } = await requireHostPage(locale);
  const t = await getTranslations("host.properties");
  const items = await listHostProperties(prisma, hostProfileId);
  if (items.length === 0) return <p className="text-muted-foreground">{t("empty")}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {items.map((p) => (
        <li key={p.id} className="flex items-center justify-between gap-4 rounded-md border p-4">
          <div className="flex flex-col gap-1">
            <Link href={`/host/properties/${p.id}`} className="font-medium hover:underline">
              {p.title}
            </Link>
            <span className="text-sm text-muted-foreground">
              {p.district} · {t("roomCount", { count: p.roomCount })}
            </span>
            {p.reviewNote && p.status === "REJECTED" && (
              <span className="text-sm text-destructive">{t("reviewNote", { note: p.reviewNote })}</span>
            )}
          </div>
          <StatusBadge status={p.status} />
        </li>
      ))}
    </ul>
  );
}
