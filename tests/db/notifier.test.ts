import { describe, expect, it } from "vitest";
import { createEmailNotifier, createRecordingNotifier } from "@/server/notifications/notifier";
import type { EmailMessage, EmailSender } from "@/server/email/sender";
import { toDbDate } from "@/domain/local-date";
import { db } from "./setup";

async function seed() {
  const host = await db.user.create({
    data: { email: "host@example.com", isHost: true, locale: "ko" },
  });
  const guest = await db.user.create({ data: { email: "guest@example.com", locale: "en" } });
  const profile = await db.hostProfile.create({ data: { userId: host.id } });
  const property = await db.property.create({
    data: { hostId: profile.id, title: "Sunny Mapo", description: "d", address: "a", district: "Mapo-gu" },
  });
  const room = await db.room.create({
    data: {
      propertyId: property.id, name: "Room A", type: "PRIVATE",
      monthlyRentKrw: 600000, depositKrw: 1000000, availableFrom: toDbDate("2027-01-01"),
    },
  });
  const booking = await db.booking.create({
    data: {
      roomId: room.id, guestId: guest.id, status: "CONFIRMED",
      checkIn: toDbDate("2027-01-01"), checkOut: toDbDate("2027-03-01"),
      priceSnapshot: { totalKrw: 1380000 }, commissionRate: "0.1000",
    },
  });
  return { host, guest, booking };
}

function fakeSender(failFirst = false) {
  const sent: EmailMessage[] = [];
  let first = true;
  const sender: EmailSender = {
    async send(msg) {
      if (failFirst && first) {
        first = false;
        throw new Error("boom");
      }
      first = false;
      sent.push(msg);
    },
  };
  return { sender, sent };
}
const opts = { appUrl: "https://app.test", adminEmails: ["a1@example.com", "a2@example.com"] };

describe("createEmailNotifier", () => {
  it("BOOKING_CONFIRMED goes to guest and host in their own locales", async () => {
    const { host, guest, booking } = await seed();
    const { sender, sent } = fakeSender();
    await createEmailNotifier(db, sender, opts).notify("BOOKING_CONFIRMED", booking.id);
    expect(sent).toHaveLength(2);
    const g = sent.find((m) => m.to === guest.email)!;
    const h = sent.find((m) => m.to === host.email)!;
    expect(g.kind).toBe("BOOKING_CONFIRMED");
    expect(g.bookingId).toBe(booking.id);
    expect(g.userId).toBe(guest.id);
    expect(g.subject).not.toMatch(/[가-힣]/);
    expect(g.text).toContain(`https://app.test/en/bookings/${booking.id}`);
    expect(h.subject).toMatch(/[가-힣]/);
    expect(h.text).toContain("https://app.test/ko/host/tenants");
  });

  it("BOOKING_REQUESTED goes to the host only, linking to requests", async () => {
    const { host, booking } = await seed();
    const { sender, sent } = fakeSender();
    await createEmailNotifier(db, sender, opts).notify("BOOKING_REQUESTED", booking.id);
    expect(sent.map((m) => m.to)).toEqual([host.email]);
    expect(sent[0]!.text).toContain("https://app.test/ko/host/requests");
  });

  it("LATE_PAYMENT_REFUNDED goes to the guest and both admins", async () => {
    const { guest, booking } = await seed();
    const { sender, sent } = fakeSender();
    await createEmailNotifier(db, sender, opts).notify("LATE_PAYMENT_REFUNDED", booking.id);
    expect(sent.map((m) => m.to).sort()).toEqual(
      ["a1@example.com", "a2@example.com", guest.email].sort(),
    );
  });

  it("keeps sending after a failure and does not throw", async () => {
    const { booking } = await seed();
    const { sender, sent } = fakeSender(true);
    await expect(
      createEmailNotifier(db, sender, opts).notify("BOOKING_CONFIRMED", booking.id),
    ).resolves.toBeUndefined();
    expect(sent).toHaveLength(1);
  });

  it("does nothing for an unknown booking", async () => {
    const { sender, sent } = fakeSender();
    await createEmailNotifier(db, sender, opts).notify("BOOKING_CONFIRMED", "nope");
    expect(sent).toHaveLength(0);
  });
});

describe("deadline row", () => {
  it("is shown for PAYMENT_REMINDER but not for BOOKING_CONFIRMED", async () => {
    const { booking } = await seed();
    await db.booking.update({
      where: { id: booking.id },
      data: { paymentDeadline: new Date("2027-01-02T03:00:00Z") },
    });
    const a = fakeSender();
    await createEmailNotifier(db, a.sender, opts).notify("PAYMENT_REMINDER", booking.id);
    expect(a.sent[0]!.text).toContain("Deadline:");
    const b = fakeSender();
    await createEmailNotifier(db, b.sender, opts).notify("BOOKING_CONFIRMED", booking.id);
    expect(b.sent).toHaveLength(2);
    for (const m of b.sent) expect(m.text).not.toMatch(/Deadline:|기한:/);
  });
});

describe("createRecordingNotifier", () => {
  it("records calls", async () => {
    const n = createRecordingNotifier();
    await n.notify("BOOKING_APPROVED", "b1");
    expect(n.calls).toEqual([{ kind: "BOOKING_APPROVED", bookingId: "b1" }]);
  });
});
