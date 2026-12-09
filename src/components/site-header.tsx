import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/i18n/navigation";
import { getSessionUser } from "@/server/auth/session";

const linkClass = "px-2 py-1 hover:underline";

export async function SiteHeader() {
  const t = await getTranslations("header");
  const signInLink = (
    <Link href="/sign-in" className={linkClass}>
      {t("signIn")}
    </Link>
  );

  return (
    <header className="border-b">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-4">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          {t("logo")}
        </Link>
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/search" className={linkClass}>
            {t("search")}
          </Link>
          {/* usePathname() is runtime data on routes with dynamic params, so it must stream. */}
          <Suspense>
            <LocaleSwitcher />
          </Suspense>
          {/* Session-dependent links stream in; the sign-in link is the static fallback. */}
          <Suspense fallback={signInLink}>
            <AuthLinks signInLink={signInLink} />
          </Suspense>
        </nav>
      </div>
    </header>
  );
}

async function AuthLinks({ signInLink }: { signInLink: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) return signInLink;
  const t = await getTranslations("header");

  return (
    <>
      <Link href="/bookings" className={linkClass}>
        {t("myBookings")}
      </Link>
      {user.isHost && (
        <Link href="/host/properties" className={linkClass}>
          {t("hostDashboard")}
        </Link>
      )}
      {user.isAdmin && (
        <Link href="/admin/reviews" className={linkClass}>
          {t("adminReviews")}
        </Link>
      )}
      <Link href="/account" className={linkClass}>
        {t("account")}
      </Link>
    </>
  );
}
