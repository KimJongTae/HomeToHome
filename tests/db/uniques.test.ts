import { describe, expect, it } from "vitest";
import { bookingData, db, seedRoom } from "./setup";

describe("unique constraints", () => {
  it("WebhookEvent (provider, eventId) is unique -> P2002", async () => {
    const data = { provider: "paypal", eventId: "WH-1", payload: {} };
    await db.webhookEvent.create({ data });
    const err = await db.webhookEvent.create({ data }).catch((e) => e);
    expect(err.code).toBe("P2002");
  });

  it("same eventId under a different provider is allowed", async () => {
    await db.webhookEvent.create({ data: { provider: "paypal", eventId: "E", payload: {} } });
    await db.webhookEvent.create({ data: { provider: "other", eventId: "E", payload: {} } });
    expect(await db.webhookEvent.count()).toBe(2);
  });

  it("Payment.providerCaptureId is unique -> P2002", async () => {
    const { roomId, guestId } = await seedRoom();
    const booking = await db.booking.create({
      data: bookingData(roomId, guestId, "2027-03-15", "2027-04-15", "REQUESTED"),
    });
    const data = {
      bookingId: booking.id, provider: "paypal", providerCaptureId: "CAP-1",
      amountKrw: 1, status: "COMPLETED",
    };
    await db.payment.create({ data });
    const err = await db.payment.create({ data }).catch((e) => e);
    expect(err.code).toBe("P2002");
  });
});
