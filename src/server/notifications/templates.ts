/**
 * Booking email templates (en/ko).
 *
 * Decision: these live as TS objects here, NOT in messages/{en,ko}.json. Emails are not
 * screen strings: they are rendered server-side per recipient locale, outside next-intl's
 * request context, and their wording changes independently of the UI copy.
 */

export type BookingNotificationKind =
  | "BOOKING_REQUESTED"
  | "BOOKING_APPROVED"
  | "BOOKING_DECLINED"
  | "PAYMENT_REMINDER"
  | "BOOKING_CONFIRMED"
  | "BOOKING_EXPIRED"
  | "LATE_PAYMENT_REFUNDED";

export type EmailLocale = "en" | "ko";

export type BookingEmailContext = {
  recipient: "guest" | "host" | "admin";
  propertyTitle: string;
  roomName: string;
  /** LocalDate 'YYYY-MM-DD'. */
  checkIn: string;
  checkOut: string;
  totalKrw: number;
  deadline?: Date;
  bookingUrl: string;
};

type Copy = { subject: string; intro: string; deadlineLabel?: string; cta: string };
type Strings = {
  property: string; room: string; stay: string; total: string; deadline: string;
  copy: Record<BookingNotificationKind, Partial<Record<BookingEmailContext["recipient"], Copy>> & { guest: Copy }>;
};

const EN: Strings = {
  property: "Property", room: "Room", stay: "Stay", total: "Total", deadline: "Deadline",
  copy: {
    BOOKING_REQUESTED: {
      guest: { subject: "Booking request sent", intro: "Your booking request was sent to the host.", cta: "View booking" },
      host: { subject: "New booking request", intro: "A guest requested to book your room. Please respond before the deadline.", cta: "Review request" },
    },
    BOOKING_APPROVED: {
      guest: { subject: "Your booking was approved: please pay", intro: "The host approved your request. Complete payment before the deadline or the booking will expire.", cta: "Pay now" },
    },
    BOOKING_DECLINED: {
      guest: { subject: "Your booking request was declined", intro: "The host declined your request. You have not been charged.", cta: "View booking" },
    },
    PAYMENT_REMINDER: {
      guest: { subject: "Reminder: payment due soon", intro: "Your payment deadline is approaching. Pay before it passes or the booking will expire.", cta: "Pay now" },
    },
    BOOKING_CONFIRMED: {
      guest: { subject: "Booking confirmed", intro: "Your payment was received and your booking is confirmed.", cta: "View booking" },
      host: { subject: "Booking confirmed: new tenant", intro: "A guest completed payment. The booking is confirmed.", cta: "View tenants" },
    },
    BOOKING_EXPIRED: {
      guest: { subject: "Your booking expired", intro: "The booking expired because it was not completed in time.", cta: "View booking" },
      host: { subject: "A booking expired", intro: "A booking expired and the room is available again.", cta: "View requests" },
    },
    LATE_PAYMENT_REFUNDED: {
      guest: { subject: "Late payment refunded", intro: "Your payment arrived after the booking expired, so it was refunded in full.", cta: "View booking" },
      admin: { subject: "Late payment was auto-refunded", intro: "A payment arrived after the booking expired and was refunded. No action is needed unless the refund fails.", cta: "View booking" },
    },
  },
};

const KO: Strings = {
  property: "숙소", room: "방", stay: "숙박 기간", total: "총 금액", deadline: "기한",
  copy: {
    BOOKING_REQUESTED: {
      guest: { subject: "예약 요청을 보냈습니다", intro: "호스트에게 예약 요청을 보냈습니다.", cta: "예약 보기" },
      host: { subject: "새 예약 요청이 도착했습니다", intro: "게스트가 방 예약을 요청했습니다. 기한 내에 응답해 주세요.", cta: "요청 확인" },
    },
    BOOKING_APPROVED: {
      guest: { subject: "예약이 승인되었습니다: 결제해 주세요", intro: "호스트가 요청을 승인했습니다. 기한 내에 결제하지 않으면 예약이 만료됩니다.", cta: "결제하기" },
    },
    BOOKING_DECLINED: {
      guest: { subject: "예약 요청이 거절되었습니다", intro: "호스트가 요청을 거절했습니다. 결제된 금액은 없습니다.", cta: "예약 보기" },
    },
    PAYMENT_REMINDER: {
      guest: { subject: "알림: 결제 기한이 다가옵니다", intro: "결제 기한이 얼마 남지 않았습니다. 기한이 지나면 예약이 만료됩니다.", cta: "결제하기" },
    },
    BOOKING_CONFIRMED: {
      guest: { subject: "예약이 확정되었습니다", intro: "결제가 완료되어 예약이 확정되었습니다.", cta: "예약 보기" },
      host: { subject: "예약 확정: 새 입주자", intro: "게스트가 결제를 완료하여 예약이 확정되었습니다.", cta: "입주자 보기" },
    },
    BOOKING_EXPIRED: {
      guest: { subject: "예약이 만료되었습니다", intro: "기한 내에 완료되지 않아 예약이 만료되었습니다.", cta: "예약 보기" },
      host: { subject: "예약이 만료되었습니다", intro: "예약이 만료되어 해당 방이 다시 예약 가능합니다.", cta: "요청 보기" },
    },
    LATE_PAYMENT_REFUNDED: {
      guest: { subject: "늦은 결제가 환불되었습니다", intro: "예약이 만료된 뒤 결제가 들어와 전액 환불했습니다.", cta: "예약 보기" },
      admin: { subject: "늦은 결제가 자동 환불되었습니다", intro: "예약 만료 후 결제가 들어와 환불되었습니다. 환불이 실패하지 않는 한 조치는 필요 없습니다.", cta: "예약 보기" },
    },
  },
};

const STRINGS: Record<EmailLocale, Strings> = { en: EN, ko: KO };

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDeadline(d: Date, locale: EmailLocale): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul",
  }).format(d) + " (KST)";
}

export function renderBookingEmail(
  kind: BookingNotificationKind,
  locale: EmailLocale,
  ctx: BookingEmailContext,
): { subject: string; html: string; text: string } {
  const s = STRINGS[locale] ?? EN;
  const variants = s.copy[kind];
  const copy = variants[ctx.recipient] ?? variants.guest;
  const total = new Intl.NumberFormat(locale, { style: "currency", currency: "KRW" }).format(ctx.totalKrw);

  const rows: [string, string][] = [
    [s.property, ctx.propertyTitle],
    [s.room, ctx.roomName],
    [s.stay, `${ctx.checkIn} ~ ${ctx.checkOut}`],
    [s.total, total],
  ];
  if (ctx.deadline) rows.push([s.deadline, formatDeadline(ctx.deadline, locale)]);

  const text = [
    copy.intro,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    `${copy.cta}: ${ctx.bookingUrl}`,
  ].join("\n");

  const html = [
    `<div style="font-family:sans-serif;max-width:560px">`,
    `<h2>${escapeHtml(copy.subject)}</h2>`,
    `<p>${escapeHtml(copy.intro)}</p>`,
    `<table>`,
    ...rows.map(([k, v]) => `<tr><td><strong>${escapeHtml(k)}</strong></td><td>${escapeHtml(v)}</td></tr>`),
    `</table>`,
    `<p><a href="${escapeHtml(ctx.bookingUrl)}">${escapeHtml(copy.cta)}</a></p>`,
    `</div>`,
  ].join("\n");

  return { subject: copy.subject, html, text };
}
