import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/i18n/navigation";

export async function SiteHeader() {
  const t = await getTranslations("header");

  return (
    <header className="border-b">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-4">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          {t("logo")}
        </Link>
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/search" className="px-2 py-1 hover:underline">
            {t("search")}
          </Link>
          <LocaleSwitcher />
          {/* Auth slot: Task 2 swaps this for sign-in / account based on session. */}
          <Link href="/sign-in" className="px-2 py-1 hover:underline">
            {t("signIn")}
          </Link>
        </nav>
      </div>
    </header>
  );
}
