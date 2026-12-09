import { getFormatter, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { SEOUL_DISTRICTS } from "@/domain/districts";
import type { LocalDate } from "@/domain/local-date";
import type { PublicRoomResult } from "@/server/search/search-rooms";

/** Room result cards. Receives public DTOs only. */
export async function ResultList({
  locale,
  results,
  dates,
}: {
  locale: "en" | "ko";
  results: PublicRoomResult[];
  dates: { checkIn: LocalDate; checkOut: LocalDate } | null;
}) {
  const t = await getTranslations("search");
  const tType = await getTranslations("host.room.types");
  const format = await getFormatter();
  const krw = (n: number) =>
    format.number(n, { style: "currency", currency: "KRW", maximumFractionDigits: 0 });

  if (results.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("results.empty")}</p>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {results.map((r) => {
        const district = SEOUL_DISTRICTS.find((d) => d.code === r.property.district)?.[locale] ?? r.property.district;
        return (
          <li key={r.roomId} data-testid="result-card" className="flex gap-3 rounded-md border p-3">
            {r.photo && (
              // eslint-disable-next-line @next/next/no-img-element -- arbitrary hosted listing photos
              <img src={r.photo} alt={t("photoAlt", { title: r.property.title })} className="h-24 w-24 shrink-0 rounded-md object-cover" />
            )}
            <div className="flex min-w-0 flex-col gap-1 text-sm">
              <Link
                href={{
                  pathname: `/properties/${r.property.id}`,
                  ...(dates ? { query: { checkIn: dates.checkIn, checkOut: dates.checkOut } } : {}),
                }}
                className="font-medium underline-offset-2 hover:underline"
              >
                {r.property.title}
              </Link>
              <p className="text-muted-foreground">
                {r.roomName} · {tType(r.roomType)} · {district}
              </p>
              <p>{t("card.perMonth", { price: krw(r.monthlyRentKrw) })}</p>
              <p className="text-muted-foreground">{t("card.deposit", { price: krw(r.depositKrw) })}</p>
              {r.stayTotalKrw !== null && (
                <p className="font-medium">{t("card.total", { price: krw(r.stayTotalKrw) })}</p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
