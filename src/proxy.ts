import type { NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";
import { PATHNAME_HEADER } from "./server/auth/next-path";

const handleI18nRouting = createMiddleware(routing);

export default function proxy(request: NextRequest) {
  // Expose the original path so auth guards can send users back after sign-in.
  // Always overwritten, so a client-supplied value is never trusted.
  request.headers.set(PATHNAME_HEADER, request.nextUrl.pathname + request.nextUrl.search);
  return handleI18nRouting(request);
}

export const config = {
  // Skip Next internals, /api and /trpc (exact or followed by /) and files with an extension.
  matcher: "/((?!api(?:/|$)|trpc(?:/|$)|_next|_vercel|.*\\..*).*)",
};
