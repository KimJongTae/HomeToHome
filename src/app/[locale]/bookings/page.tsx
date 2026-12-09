import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { BookingStatusBadge } from "@/components/booking/status-badge";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { requireUser } from "@/server/auth/session";
import { listGuestBookings } from "@/server/bookings/queries";
import { prisma } from "@/server/db";

export async function generateMetadata({ params }: PageProps<"/[locale]/bookings">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: "booking.list" });
  return { title: t("title") };
}

export default async function MyBookingsPage({ params }: PageProps<"/[locale]/bookings">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("booking.list");

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-8">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <Suspense>
        <BookingList />
      </Suspense>
    </main>
  );
}

async function BookingList() {
  const user = await requireUser();
  await connection();
  const items = await listGuestBookings(prisma, user.id, new Date());
  const t = await getTranslations("booking.list");
  const format = await getFormatter();
  const krw = (n: number) =>
    format.number(n, { style: "currency", currency: "KRW", maximumFractionDigits: 0 });

  if (items.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground">{t("empty")}</p>
        <Link href="/search" className="text-sm underline">{t("findRoom")}</Link>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {items.map((b) => (
        <li
          key={b.id}
          data-testid="booking-item"
          className="flex items-center justify-between gap-4 rounded-md border p-4"
        >
          <div className="flex flex-col gap-1">
            <Link href={`/bookings/${b.id}`} className="font-medium hover:underline">
              {b.property.title}
            </Link>
            <span className="text-sm text-muted-foreground">
              {b.roomName} · {t("dates", { checkIn: b.checkIn, checkOut: b.checkOut })}
            </span>
            <span className="text-sm">{t("total", { price: krw(b.totalKrw) })}</span>
          </div>
          <BookingStatusBadge status={b.status} />
        </li>
      ))}
    </ul>
  );
}
