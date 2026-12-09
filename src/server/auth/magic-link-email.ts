import { createTranslator } from "next-intl";
import en from "../../../messages/en.json";
import ko from "../../../messages/ko.json";
import type { Locale } from "@/i18n/routing";

const messages = { en, ko } as const;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Subject and bodies of the sign-in email, in the recipient's locale. */
export function renderMagicLinkEmail(locale: Locale, url: string, minutes: number) {
  const t = createTranslator({ locale, messages: messages[locale], namespace: "email.magicLink" });
  const subject = t("subject");
  const intro = t("intro");
  const button = t("button");
  const expiry = t("expiry", { minutes });
  const ignore = t("ignore");
  const href = escapeHtml(url);

  const html = `<!doctype html>
<html lang="${locale}"><body style="font-family:sans-serif;line-height:1.5">
<p>${escapeHtml(intro)}</p>
<p><a href="${href}" style="display:inline-block;padding:10px 16px;background:#111;color:#fff;text-decoration:none;border-radius:6px">${escapeHtml(button)}</a></p>
<p style="font-size:13px;color:#555">${escapeHtml(expiry)}<br>${escapeHtml(ignore)}</p>
<p style="font-size:12px;color:#777;word-break:break-all">${href}</p>
</body></html>`;
  const text = `${intro}\n\n${url}\n\n${expiry}\n${ignore}\n`;
  return { subject, html, text };
}
