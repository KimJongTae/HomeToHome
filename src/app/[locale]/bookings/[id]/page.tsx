import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { DeadlineCountdown } from "@/components/booking/deadline-countdown";
import { PayPanel } from "@/components/booking/pay-panel";
import { BookingStatusBadge } from "@/components/booking/status-badge";
import { WithdrawButton } from "@/components/booking/withdraw-button";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { requireUser } from "@/server/auth/session";
import { getGuestBooking } from "@/server/bookings/queries";
import { prisma } from "@/server/db";
import { getFxSource, krwToUsdCents } from "@/server/payments/fx";
import { getPaymentProvider, type PaymentProvider } from "@/server/payments/provider";

export async function generateMetadata({ params }: PageProps<"/[locale]/bookings/[id]">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: "booking.list" });
  return { title: t("title") };
}

export default function BookingDetailPage(props: PageProps<"/[locale]/bookings/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-8">
      {/* params are URL data: read them inside Suspense so the shell stays shared. */}
      <Suspense>
        <BookingDetail params={props.params} />
      </Suspense>
    </main>
  );
}

const SEOUL = "Asia/Seoul";

async function BookingDetail({ params }: { params: PageProps<"/[locale]/bookings/[id]">["params"] }) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const user = await requireUser();
  await connection();
  const booking = await getGuestBooking(prisma, user.id, id, new Date());
  if (!booking) notFound();

  const t = await getTranslations("booking.detail");
  const format = await getFormatter();
  const krw = (n: number) =>
    format.number(n, { style: "currency", currency: "KRW", maximumFractionDigits: 0 });
  const when = (d: Date) => format.dateTime(d, { dateStyle: "medium", timeStyle: "short", timeZone: SEOUL });

  const { status } = booking;
  const deadline =
    status === "REQUESTED" ? booking.hostResponseDeadline
    : status === "AWAITING_PAYMENT" ? booking.paymentDeadline
    : null;

  return (
    <>
      <Link href="/bookings" className="text-sm underline">{t("back")}</Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">
          <Link href={`/properties/${booking.property.id}`} className="hover:underline">
            {booking.property.title}
          </Link>
        </h1>
        <BookingStatusBadge status={status} />
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="font-medium">{t("room")}</dt>
        <dd>{booking.roomName}</dd>
        <dt className="font-medium">{t("dates")}</dt>
        <dd>{booking.checkIn} – {booking.checkOut}</dd>
        <dt className="font-medium">{t("total")}</dt>
        <dd>{krw(booking.totalKrw)}</dd>
        <dt className="font-medium">{t("deposit")}</dt>
        <dd>{krw(booking.depositKrw)}</dd>
        <dt className="font-medium">{t("address")}</dt>
        <dd>{booking.exactAddress ?? t("addressHidden")}</dd>
      </dl>

      {deadline && (
        <div className="flex flex-col gap-1">
          <p className="text-sm">
            {status === "REQUESTED"
              ? t("hostDeadline", { deadline: when(deadline) })
              : t("paymentDeadline", { deadline: when(deadline) })}
          </p>
          <DeadlineCountdown deadline={deadline.toISOString()} />
        </div>
      )}
      {status === "EXPIRED_UNPAID" && <p className="text-sm text-muted-foreground">{t("expiredUnpaid")}</p>}
      {status === "EXPIRED_NO_RESPONSE" && (
        <p className="text-sm text-muted-foreground">{t("expiredNoResponse")}</p>
      )}

      {status === "AWAITING_PAYMENT" && <Payment bookingId={booking.id} totalKrw={booking.totalKrw} />}

      {(status === "REQUESTED" || status === "AWAITING_PAYMENT") && <WithdrawButton bookingId={booking.id} />}
    </>
  );
}

async function Payment({ bookingId, totalKrw }: { bookingId: string; totalKrw: number }) {
  const format = await getFormatter();
  // Production without PayPal keys throws here: show a notice instead of failing the whole page.
  let provider: PaymentProvider["name"];
  try {
    provider = getPaymentProvider().name;
  } catch (e) {
    console.error("Payment provider unavailable:", e instanceof Error ? e.message : "unknown error");
    const t = await getTranslations("booking.pay");
    return (
      <section data-testid="pay-panel" className="flex flex-col gap-3 rounded-md border p-4">
        <h2 className="text-lg font-semibold">{t("heading")}</h2>
        <p role="alert" className="text-sm text-destructive">{t("unavailable")}</p>
      </section>
    );
  }

  // Display estimate only, with the same rounding the order uses; the order is priced on the server.
  let usdText: string | null = null;
  try {
    const cents = krwToUsdCents(totalKrw, await getFxSource().krwPerUsd());
    usdText = format.number(cents / 100, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  } catch (e) {
    console.error("FX estimate unavailable:", e instanceof Error ? e.message : "unknown error");
  }

  return (
    <PayPanel
      bookingId={bookingId}
      provider={provider}
      paypalClientId={process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID || process.env.PAYPAL_CLIENT_ID || null}
      totalText={format.number(totalKrw, { style: "currency", currency: "KRW", maximumFractionDigits: 0 })}
      usdText={usdText}
    />
  );
}
