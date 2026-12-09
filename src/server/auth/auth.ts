import "server-only";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins";
import type { PrismaClient } from "@/generated/prisma/client";
import { defaultLocale, locales, type Locale } from "@/i18n/routing";
import { prisma } from "@/server/db";
import { getEmailSender, type EmailSender } from "@/server/email/sender";
import { isAdminEmail } from "./admin";
import { renderMagicLinkEmail } from "./magic-link-email";

/** Magic links expire after 15 minutes. */
export const MAGIC_LINK_EXPIRES_IN_SECONDS = 15 * 60;

function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}

/** First path segment of a relative or absolute URL when it is a supported locale ("/ko/search" -> "ko"). */
export function localeFromPath(url: unknown): Locale | null {
  if (typeof url !== "string" || url === "") return null;
  try {
    const segment = new URL(url, "http://localhost").pathname.split("/")[1];
    return isLocale(segment) ? segment : null;
  } catch {
    return null;
  }
}

type LocaleContext = {
  body?: unknown;
  query?: unknown;
  getCookie?: (key: string) => string | null;
} | null | undefined;

/**
 * Locale of the request that triggered an auth action, for users whose stored locale
 * we do not know yet: the callbackURL path (magic link), then the next-intl NEXT_LOCALE
 * cookie (OAuth callbacks), then the default.
 */
function requestLocale(ctx: LocaleContext): Locale {
  const fromBody = (ctx?.body as { callbackURL?: unknown } | undefined)?.callbackURL;
  const fromQuery = (ctx?.query as { callbackURL?: unknown } | undefined)?.callbackURL;
  const fromCookie = ctx?.getCookie?.("NEXT_LOCALE");
  return (
    localeFromPath(fromBody) ??
    localeFromPath(fromQuery) ??
    (isLocale(fromCookie) ? fromCookie : null) ??
    defaultLocale
  );
}

export function createAuth(db: PrismaClient, deps: { emailSender: EmailSender }) {
  const socialProviders: BetterAuthOptions["socialProviders"] = {};
  if (process.env.GOOGLE_CLIENT_ID) {
    socialProviders.google = {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    };
  }

  return betterAuth({
    database: prismaAdapter(db, { provider: "postgresql" }),
    socialProviders,
    user: {
      additionalFields: {
        locale: { type: "string", required: false, defaultValue: defaultLocale, input: true },
        isHost: { type: "boolean", required: false, defaultValue: false, input: false },
        isAdmin: { type: "boolean", required: false, defaultValue: false, input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          async before(user, ctx) {
            // `user.locale` is just the field default here, so take the request's locale.
            return {
              data: {
                ...user,
                locale: requestLocale(ctx),
                isAdmin: isAdminEmail(user.email, process.env.ADMIN_EMAILS),
              },
            };
          },
        },
        update: {
          async before(data) {
            if ("locale" in data && !isLocale(data.locale)) {
              throw new APIError("BAD_REQUEST", { message: "Unsupported locale" });
            }
          },
        },
      },
      session: {
        create: {
          // Promote users added to ADMIN_EMAILS after sign-up, on their next sign-in.
          async before(session) {
            const user = await db.user.findUnique({
              where: { id: session.userId },
              select: { email: true, isAdmin: true },
            });
            if (user && !user.isAdmin && isAdminEmail(user.email, process.env.ADMIN_EMAILS)) {
              await db.user.update({ where: { id: session.userId }, data: { isAdmin: true } });
            }
          },
        },
      },
    },
    plugins: [
      magicLink({
        expiresIn: MAGIC_LINK_EXPIRES_IN_SECONDS,
        async sendMagicLink({ email, url }, ctx) {
          const existing = await db.user.findUnique({
            where: { email },
            select: { id: true, locale: true },
          });
          const locale = isLocale(existing?.locale) ? existing.locale : requestLocale(ctx);
          const content = renderMagicLinkEmail(locale, url, MAGIC_LINK_EXPIRES_IN_SECONDS / 60);
          await deps.emailSender.send({
            to: email,
            kind: "MAGIC_LINK",
            userId: existing?.id,
            ...content,
          });
        },
      }),
      // Must stay last: lets server actions set auth cookies via next/headers.
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

export const auth = createAuth(prisma, { emailSender: getEmailSender(prisma) });
