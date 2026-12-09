import { describe, expect, it } from "vitest";
import { renderBookingEmail, type BookingNotificationKind } from "./templates";

const KINDS: BookingNotificationKind[] = [
  "BOOKING_REQUESTED", "BOOKING_APPROVED", "BOOKING_DECLINED", "PAYMENT_REMINDER",
  "BOOKING_CONFIRMED", "BOOKING_EXPIRED", "LATE_PAYMENT_REFUNDED",
];
const ctx = {
  recipient: "guest" as const,
  propertyTitle: "Sunny Mapo",
  roomName: "Room A",
  checkIn: "2027-01-01",
  checkOut: "2027-03-01",
  totalKrw: 1380000,
  deadline: new Date("2027-01-02T03:00:00Z"),
  bookingUrl: "https://app.test/en/bookings/b1",
};

describe("renderBookingEmail", () => {
  for (const locale of ["en", "ko"] as const) {
    for (const kind of KINDS) {
      it(`renders ${kind} in ${locale}`, () => {
        const m = renderBookingEmail(kind, locale, ctx);
        expect(m.subject.trim()).not.toBe("");
        expect(m.text.trim()).not.toBe("");
        expect(m.html.trim()).not.toBe("");
        expect(m.text).toContain(ctx.bookingUrl);
        if (locale === "ko") expect(m.subject).toMatch(/[가-힣]/);
      });
    }
    it(`formats KRW in ${locale}`, () => {
      const expected = new Intl.NumberFormat(locale, { style: "currency", currency: "KRW" }).format(1380000);
      expect(expected).toContain("₩1,380,000");
      const m = renderBookingEmail("BOOKING_APPROVED", locale, ctx);
      expect(m.text).toContain(expected);
      expect(m.html).toContain(expected);
    });
  }

  it("renders without a deadline", () => {
    const { deadline: _d, ...rest } = ctx;
    expect(
      renderBookingEmail("BOOKING_REQUESTED", "en", { ...rest, recipient: "host" }).text,
    ).toContain(ctx.bookingUrl);
  });

  it("escapes HTML in the property title", () => {
    const m = renderBookingEmail("BOOKING_CONFIRMED", "en", {
      ...ctx, propertyTitle: "<script>alert(1)</script>",
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
  });
});
