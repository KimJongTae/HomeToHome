import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // Skip Next internals, /api and /trpc (exact or followed by /) and files with an extension.
  matcher: "/((?!api(?:/|$)|trpc(?:/|$)|_next|_vercel|.*\\..*).*)",
};
