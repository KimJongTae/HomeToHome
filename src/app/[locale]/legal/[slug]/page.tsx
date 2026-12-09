import { Suspense } from "react";
import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { routing } from "@/i18n/routing";

/** The only legal pages; the slug maps to its key under `legal`. */
const PAGES = { terms: "terms", privacy: "privacy", "refund-policy": "refundPolicy" } as const;
type Slug = keyof typeof PAGES;

const isSlug = (s: string): s is Slug => Object.hasOwn(PAGES, s);

export function generateStaticParams() {
  return Object.keys(PAGES).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/legal/[slug]">): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale) || !isSlug(slug)) notFound();
  const t = await getTranslations({ locale, namespace: "legal" });
  return { title: t(`${PAGES[slug]}.title`) };
}

export default function LegalPage(props: PageProps<"/[locale]/legal/[slug]">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-8">
      {/* params are URL data: read them inside Suspense so the shell stays shared. */}
      <Suspense>
        <LegalContent params={props.params} />
      </Suspense>
    </main>
  );
}

async function LegalContent({ params }: { params: PageProps<"/[locale]/legal/[slug]">["params"] }) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale) || !isSlug(slug)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("legal");
  // Terms and the refund policy both carry the refund rules summary (spec 4.4, 4.5).
  const withSummary = slug !== "privacy";

  return (
    <>
      <h1 className="text-2xl font-semibold">{t(`${PAGES[slug]}.title`)}</h1>
      <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">{t("placeholder")}</p>
      {withSummary && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{t("summary.heading")}</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>{t("summary.before30")}</li>
            <li>{t("summary.within30")}</li>
            <li>{t("summary.afterMoveIn")}</li>
            <li>{t("summary.deposit")}</li>
            <li>{t("summary.howTo")}</li>
          </ul>
        </section>
      )}
    </>
  );
}
