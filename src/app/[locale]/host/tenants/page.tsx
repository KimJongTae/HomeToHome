import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { BookingStatusBadge } from "@/components/booking/status-badge";
import { routing } from "@/i18n/routing";
import { listHostTenants, type HostTenantItem } from "@/server/bookings/queries";
import { prisma } from "@/server/db";
import { requireHostPage } from "@/server/host/require-host-page";

export async function generateMetadata({ params }: PageProps<"/[locale]/host/tenants">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: "host.tenants" });
  return { title: t("title") };
}

export default async function HostTenantsPage({ params }: PageProps<"/[locale]/host/tenants">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("host.tenants");

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-8">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <Suspense>
        <TenantSections locale={locale} />
      </Suspense>
    </main>
  );
}

async function TenantSections({ locale }: { locale: string }) {
  const { user } = await requireHostPage(locale);
  await connection();
  const t = await getTranslations("host.tenants");
  const groups = await listHostTenants(prisma, user.id, new Date());
  const format = await getFormatter();
  const krw = (n: number) => format.number(n, { style: "currency", currency: "KRW", maximumFractionDigits: 0 });

  const sections: [keyof typeof groups, HostTenantItem[]][] = [
    ["current", groups.current],
    ["upcoming", groups.upcoming],
    ["past", groups.past],
  ];
  return (
    <>
      {sections.map(([key, items]) => (
        <section key={key} data-testid={`tenants-${key}`} className="flex flex-col gap-3">
          <h2 className="font-semibold">{t(key)}</h2>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("none")}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {items.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-4 rounded-md border p-4">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium">
                      {b.guestName ? `${b.guestName} (${b.guestEmail})` : b.guestEmail}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {b.propertyTitle} · {b.roomName} · {t("dates", { checkIn: b.checkIn, checkOut: b.checkOut })}
                    </span>
                    <span className="text-sm">{krw(b.totalKrw)}</span>
                  </div>
                  <BookingStatusBadge status={b.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
