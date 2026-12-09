import { Suspense } from "react";
import { hasLocale } from "next-intl";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { updatePropertyAction } from "@/app/[locale]/host/actions";
import { PhotoUploader } from "@/components/host/photo-uploader";
import { PropertyForm } from "@/components/host/property-form";
import { PropertyStatusActions } from "@/components/host/status-actions";
import { StatusBadge } from "@/components/host/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { prisma } from "@/server/db";
import { requireHostPage } from "@/server/host/require-host-page";
import { ListingError } from "@/server/listings/errors";
import {
  getHostProperty,
  MAX_PROPERTY_PHOTOS,
  type HostPropertyDetail,
} from "@/server/listings/property-service";

export default function PropertyPage({ params }: PageProps<"/[locale]/host/properties/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-8">
      <Suspense>
        <PropertyContent params={params} />
      </Suspense>
    </main>
  );
}

async function loadProperty(hostProfileId: string, id: string): Promise<HostPropertyDetail> {
  try {
    return await getHostProperty(prisma, hostProfileId, id);
  } catch (e) {
    // Do not reveal whether someone else's property exists.
    if (e instanceof ListingError) notFound();
    throw e;
  }
}

async function PropertyContent({ params }: { params: PageProps<"/[locale]/host/properties/[id]">["params"] }) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const { hostProfileId } = await requireHostPage(locale);
  const t = await getTranslations({ locale, namespace: "host.property" });
  const format = await getFormatter({ locale });
  const p = await loadProperty(hostProfileId, id);

  return (
    <>
      <Link href="/host/properties" className="text-sm underline">{t("backToList")}</Link>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">{p.title}</h1>
        <StatusBadge status={p.status} />
      </div>
      {p.status === "REJECTED" && p.reviewNote && (
        <p className="text-sm text-destructive">{t("reviewNote", { note: p.reviewNote })}</p>
      )}
      <PropertyStatusActions propertyId={p.id} status={p.status} />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("detailsHeading")}</h2>
        <PropertyForm
          action={updatePropertyAction.bind(null, p.id)}
          mapsKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || undefined}
          defaults={{
            title: p.title,
            description: p.description,
            address: p.address,
            district: p.district,
            genderPolicy: p.genderPolicy,
            lat: p.lat,
            lng: p.lng,
            amenities: p.amenities.join(", "),
            rules: p.rules ?? "",
          }}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("photosHeading")}</h2>
        <PhotoUploader target={{ propertyId: p.id }} initial={p.photos} max={MAX_PROPERTY_PHOTOS} />
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold">{t("roomsHeading")}</h2>
          <Link href={`/host/properties/${p.id}/rooms/new`} className={buttonVariants({ variant: "outline" })}>
            {t("addRoom")}
          </Link>
        </div>
        {p.rooms.length === 0 && <p className="text-sm text-muted-foreground">{t("noRooms")}</p>}
        <ul className="flex flex-col gap-2">
          {p.rooms.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-4 rounded-md border p-3">
              <Link href={`/host/properties/${p.id}/rooms/${r.id}`} className="font-medium hover:underline">
                {r.name}
              </Link>
              <span className="text-sm text-muted-foreground">
                {format.number(r.monthlyRentKrw, { style: "currency", currency: "KRW", maximumFractionDigits: 0 })}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
