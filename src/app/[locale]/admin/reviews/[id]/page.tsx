import { Suspense } from "react";
import { hasLocale } from "next-intl";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { ReviewForm } from "@/components/admin/review-form";
import type { PropertyStatusValue } from "@/components/host/status-badge";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import {
  getReviewDetail,
  MAX_REVIEW_NOTE,
  type ReviewDetail,
} from "@/server/admin/review-service";
import { requireAdmin } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { ListingError } from "@/server/listings/errors";

export default function ReviewDetailPage({ params }: PageProps<"/[locale]/admin/reviews/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-8">
      <Suspense>
        <Content params={params} />
      </Suspense>
    </main>
  );
}

async function load(id: string): Promise<ReviewDetail> {
  try {
    return await getReviewDetail(prisma, id);
  } catch (e) {
    if (e instanceof ListingError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
}

async function Content({ params }: { params: PageProps<"/[locale]/admin/reviews/[id]">["params"] }) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  await requireAdmin();
  const t = await getTranslations("admin.detail");
  const tStatus = await getTranslations("host.status");
  const tType = await getTranslations("host.room.types");
  const format = await getFormatter();
  const krw = (n: number) => format.number(n, { style: "currency", currency: "KRW", maximumFractionDigits: 0 });
  const p = await load(id);
  const photos = [...p.photos, ...p.rooms.flatMap((r) => r.photos)];

  return (
    <>
      <Link href="/admin/reviews" className="text-sm underline">{t("back")}</Link>
      <h1 className="text-xl font-semibold">{p.title}</h1>
      <p className="text-sm text-muted-foreground">{t("status", { status: tStatus(p.status as PropertyStatusValue) })}</p>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="font-medium">{t("host")}</dt>
        <dd>{p.hostEmail}</dd>
        <dt className="font-medium">{t("address")}</dt>
        <dd>{p.address} ({p.district})</dd>
        <dt className="font-medium">{t("coordinates")}</dt>
        <dd>{p.lat ?? "-"}, {p.lng ?? "-"}</dd>
      </dl>
      <p className="whitespace-pre-wrap text-sm">{p.description}</p>
      {p.amenities.length > 0 && <p className="text-sm">{t("amenities")}: {p.amenities.join(", ")}</p>}
      {p.rules && <p className="text-sm">{t("rules")}: {p.rules}</p>}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t("rooms")}</h2>
        {p.rooms.length === 0 && <p className="text-sm text-muted-foreground">{t("noRooms")}</p>}
        <ul className="flex flex-col gap-2">
          {p.rooms.map((r) => (
            <li key={r.id} className="rounded-md border p-3 text-sm">
              <p className="font-medium">{r.name} · {tType(r.type as "PRIVATE" | "SHARED" | "STUDIO")}</p>
              <p>{t("rent")}: {krw(r.monthlyRentKrw)}</p>
              <p>{t("deposit")}: {krw(r.depositKrw)}</p>
              <p>{t("availableFrom")}: {r.availableFrom}</p>
              <p>{t("maxOccupants")}: {r.maxOccupants}</p>
              <p>{t("roomStatus", { status: t(`roomStatuses.${r.status === "ACTIVE" ? "ACTIVE" : "INACTIVE"}`) })}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t("photos")}</h2>
        {photos.length === 0 && <p className="text-sm text-muted-foreground">{t("noPhotos")}</p>}
        <div className="grid grid-cols-2 gap-2">
          {photos.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- admin preview of arbitrary hosted photos
            <img key={`${src}-${i}`} src={src} alt={t("photoAlt", { n: i + 1 })} className="h-40 w-full rounded-md object-cover" />
          ))}
        </div>
      </section>

      {p.status === "PENDING_REVIEW" ? (
        <ReviewForm propertyId={p.id} updatedAt={p.updatedAt.toISOString()} maxNote={MAX_REVIEW_NOTE} />
      ) : (
        <p className="text-sm text-muted-foreground">{t("notPending")}</p>
      )}
    </>
  );
}
