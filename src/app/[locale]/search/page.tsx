import { Suspense } from "react";
import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ResultList } from "@/components/search/result-list";
import { ResultsLayout } from "@/components/search/results-layout";
import { ResultsMap, type MapPoint } from "@/components/search/results-map";
import { SearchFilters } from "@/components/search/search-filters";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { parseSearchQuery } from "@/domain/search-query";
import { prisma } from "@/server/db";
import { searchRooms } from "@/server/search/search-rooms";

export async function generateMetadata({ params }: PageProps<"/[locale]/search">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: "search" });
  return { title: t("title") };
}

export default function SearchPage({ params, searchParams }: PageProps<"/[locale]/search">) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 p-6">
      <Suspense>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<PageProps<"/[locale]/search">, "params" | "searchParams">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const raw = await searchParams;
  const { query, issues } = parseSearchQuery(raw);
  await connection();
  const { results, total, page, pageSize } = await searchRooms(prisma, query, new Date());
  const t = await getTranslations("search");

  const dates =
    query.checkIn !== undefined && query.checkOut !== undefined
      ? { checkIn: query.checkIn, checkOut: query.checkOut }
      : null;

  // One marker per distinct property, at its approximate point only.
  const seen = new Set<string>();
  const points: MapPoint[] = [];
  for (const r of results) {
    if (seen.has(r.property.id) || !r.property.approx) continue;
    seen.add(r.property.id);
    points.push({ propertyId: r.property.id, title: r.property.title, position: r.property.approx });
  }

  const pages = Math.max(1, Math.ceil(total / pageSize));
  const carried: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const val = Array.isArray(v) ? v[0] : v;
    if (k !== "page" && val) carried[k] = val;
  }
  const pageHref = (n: number) => ({ pathname: "/search", query: { ...carried, page: String(n) } });

  return (
    <>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <SearchFilters locale={locale} query={query} />
      {issues.length > 0 && (
        <ul className="flex flex-col gap-1" role="status">
          {issues.map((code) => (
            <li key={code} className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {t(`issues.${code}`)}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">{t("results.count", { count: total })}</p>
      <ResultsLayout
        list={
          <div className="flex flex-col gap-4">
            <ResultList locale={locale} results={results} dates={dates} />
            {pages > 1 && (
              <nav aria-label={t("pagination.label")} className="flex items-center justify-between text-sm">
                {page > 1 ? <Link href={pageHref(page - 1)} className="underline">{t("pagination.prev")}</Link> : <span />}
                <span>{t("pagination.page", { page, pages })}</span>
                {page < pages ? <Link href={pageHref(page + 1)} className="underline">{t("pagination.next")}</Link> : <span />}
              </nav>
            )}
          </div>
        }
        map={<ResultsMap apiKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || undefined} points={points} />}
      />
    </>
  );
}
