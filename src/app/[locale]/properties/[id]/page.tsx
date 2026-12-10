import { cache, Suspense } from "react";
import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { ApproxMap } from "@/components/property/approx-map";
import { PricePreview } from "@/components/property/price-preview";
import { APPROX_RADIUS_M } from "@/domain/approximate-location";
import { SEOUL_DISTRICTS } from "@/domain/districts";
import { parseLocalDate } from "@/domain/local-date";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { prisma } from "@/server/db";
import { getPublicProperty } from "@/server/search/get-public-property";

/** Shared by generateMetadata and the page so one request runs one query. */
const loadProperty = cache((id: string) => getPublicProperty(prisma, id));

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/properties/[id]">): Promise<Metadata> {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const detail = await loadProperty(id);
  if (!detail) {
    const t = await getTranslations({ locale, namespace: "property.meta" });
    return { title: t("notFoundTitle") };
  }
  return { title: detail.property.title };
}

export default function PropertyPage(props: PageProps<"/[locale]/properties/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-6">
      <Suspense>
        <Content {...props} />
      </Suspense>
    </main>
  );
}

function validDate(v: string | string[] | undefined): string {
  const s = Array.isArray(v) ? v[0] : v;
  if (!s) return "";
  try {
    return parseLocalDate(s);
  } catch {
    return "";
  }
}

async function Content({ params, searchParams }: PageProps<"/[locale]/properties/[id]">) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const sp = await searchParams;
  const detail = await loadProperty(id);
  if (!detail) notFound();
  const { property: p, rooms } = detail;

  const t = await getTranslations("property");
  const tType = await getTranslations("host.room.types");
  const format = await getFormatter();
  const krw = (n: number) =>
    format.number(n, { style: "currency", currency: "KRW", maximumFractionDigits: 0 });
  const district = SEOUL_DISTRICTS.find((d) => d.code === p.district)?.[locale] ?? p.district;

  return (
    <>
      <Link href="/search" className="text-sm underline">{t("backToSearch")}</Link>
      <h1 className="text-2xl font-semibold">{p.title}</h1>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="font-medium">{t("district")}</dt>
        <dd>{district}</dd>
        <dt className="font-medium">{t("genderPolicy")}</dt>
        <dd>{t(`gender.${p.genderPolicy}`)}</dd>
      </dl>
      <p className="whitespace-pre-wrap text-sm">{p.description}</p>
      {p.amenities.length > 0 && (
        <p className="text-sm"><span className="font-medium">{t("amenities")}:</span> {p.amenities.join(", ")}</p>
      )}
      {p.rules && <p className="text-sm"><span className="font-medium">{t("rules")}:</span> {p.rules}</p>}

      {p.photos.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{t("photos")}</h2>
          <div className="grid grid-cols-2 gap-2">
            {p.photos.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element -- arbitrary hosted listing photos
              <img key={`${src}-${i}`} src={src} alt={t("photoAlt", { n: i + 1 })} className="h-40 w-full rounded-md object-cover" />
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t("rooms")}</h2>
        {rooms.length === 0 && <p className="text-sm text-muted-foreground">{t("noRooms")}</p>}
        <ul className="flex flex-col gap-2">
          {rooms.map((r) => (
            <li key={r.id} className="rounded-md border p-3 text-sm">
              <p className="font-medium">{r.name} · {tType(r.type)}</p>
              <p>{t("room.rent")}: {krw(r.monthlyRentKrw)}</p>
              <p>{t("room.deposit")}: {krw(r.depositKrw)}</p>
              <p>{t("room.availableFrom")}: {r.availableFrom}</p>
              <p>{t("room.maxOccupants")}: {r.maxOccupants}</p>
            </li>
          ))}
        </ul>
      </section>

      {p.approx && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{t("location")}</h2>
          <p className="text-sm text-muted-foreground">{t("locationHint")}</p>
          <ApproxMap
            apiKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || undefined}
            center={p.approx}
            radiusM={APPROX_RADIUS_M}
          />
        </section>
      )}

      {rooms.length > 0 && (
        <PricePreview
          propertyId={p.id}
          rooms={rooms.map((r) => ({
            id: r.id, name: r.name, monthlyRentKrw: r.monthlyRentKrw, depositKrw: r.depositKrw,
            maxOccupants: r.maxOccupants,
          }))}
          initialCheckIn={validDate(sp.checkIn)}
          initialCheckOut={validDate(sp.checkOut)}
        />
      )}
    </>
  );
}
