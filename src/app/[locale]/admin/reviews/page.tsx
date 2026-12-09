import { Suspense } from "react";
import { hasLocale } from "next-intl";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { listPendingReviews } from "@/server/admin/review-service";
import { requireAdmin } from "@/server/auth/session";
import { prisma } from "@/server/db";

export default async function ReviewsPage({ params }: PageProps<"/[locale]/admin/reviews">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("admin.list");

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-8">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <Suspense>
        <PendingList />
      </Suspense>
    </main>
  );
}

async function PendingList() {
  await requireAdmin();
  const t = await getTranslations("admin.list");
  const format = await getFormatter();
  const items = await listPendingReviews(prisma);
  if (items.length === 0) return <p className="text-muted-foreground">{t("empty")}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {items.map((p) => (
        <li key={p.id} className="flex flex-col gap-1 rounded-md border p-4">
          <Link href={`/admin/reviews/${p.id}`} className="font-medium hover:underline">
            {p.title}
          </Link>
          <span className="text-sm text-muted-foreground">
            {p.district} · {p.hostEmail}
          </span>
          <span className="text-sm text-muted-foreground">
            {t("submitted", {
              date: format.dateTime(p.submittedAt, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" }),
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}
