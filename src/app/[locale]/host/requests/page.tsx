import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { RequestCard } from "@/components/host/request-card";
import { routing } from "@/i18n/routing";
import { listHostRequests } from "@/server/bookings/queries";
import { prisma } from "@/server/db";
import { requireHostPage } from "@/server/host/require-host-page";

export async function generateMetadata({ params }: PageProps<"/[locale]/host/requests">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: "host.requests" });
  return { title: t("title") };
}

export default async function HostRequestsPage({ params }: PageProps<"/[locale]/host/requests">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("host.requests");

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-8">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <Suspense>
        <RequestList locale={locale} />
      </Suspense>
    </main>
  );
}

async function RequestList({ locale }: { locale: string }) {
  const { user } = await requireHostPage(locale);
  await connection();
  const t = await getTranslations("host.requests");
  const items = await listHostRequests(prisma, user.id, new Date());
  if (items.length === 0) return <p className="text-muted-foreground">{t("empty")}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {items.map((r) => (
        <RequestCard
          key={r.id}
          request={{ ...r, hostResponseDeadline: r.hostResponseDeadline?.toISOString() ?? null }}
        />
      ))}
    </ul>
  );
}
