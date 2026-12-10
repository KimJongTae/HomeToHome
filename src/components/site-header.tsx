import { Suspense } from "react";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/i18n/navigation";
import { getSessionUser } from "@/server/auth/session";
import { listHostRequests } from "@/server/bookings/queries";
import { prisma } from "@/server/db";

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

/** Pending (not yet lazily expired) request count; nothing when zero. */
async function PendingRequestsBadge({ hostUserId }: { hostUserId: string }) {
  await connection();
  const count = (await listHostRequests(prisma, hostUserId, new Date())).length;
  if (count === 0) return null;
  return (
    <span
      data-testid="pending-requests-badge"
      className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs text-primary-foreground"
    >
      {count}
    </span>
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
        <>
          <Link href="/host/properties" className={linkClass}>
            {t("hostDashboard")}
          </Link>
          <Link href="/host/requests" className={linkClass}>
            {t("requests")}
            <Suspense>
              <PendingRequestsBadge hostUserId={user.id} />
            </Suspense>
          </Link>
        </>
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
