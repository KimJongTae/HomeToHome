import { forbidden, redirect } from "next/navigation";
import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
import { auth } from "./auth";
import { authorize, AuthzError, type AccessLevel, type SessionUser } from "./guards";
import { PATHNAME_HEADER, safeNextPath } from "./next-path";

export type { SessionUser } from "./guards";

/** The signed-in user for the current request, or null. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const u = session.user;
  return {
    id: u.id,
    email: u.email,
    // Better Auth stores "" when no name was given.
    name: u.name ? u.name : null,
    locale: u.locale ?? "en",
    isHost: u.isHost ?? false,
    isAdmin: u.isAdmin ?? false,
  };
}

async function requireLevel(need: AccessLevel): Promise<SessionUser> {
  const user = await getSessionUser();
  try {
    return authorize(user, need);
  } catch (e) {
    if (!(e instanceof AuthzError)) throw e;
    if (e.code === "FORBIDDEN") forbidden();
    const locale = await getLocale();
    const current = (await headers()).get(PATHNAME_HEADER);
    const next = safeNextPath(current, `/${locale}`);
    redirect(`/${locale}/sign-in?next=${encodeURIComponent(next)}`);
  }
}

/** Any signed-in user; otherwise redirects to /[locale]/sign-in?next=<current path>. */
export const requireUser = () => requireLevel("user");
/** Signed-in host; anonymous users go to sign-in, others get the 403 page. */
export const requireHost = () => requireLevel("host");
/** Signed-in admin; anonymous users go to sign-in, others get the 403 page. */
export const requireAdmin = () => requireLevel("admin");
