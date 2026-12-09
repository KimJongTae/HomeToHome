import { describe, expect, it } from "vitest";
import { liveBookingOverlapWhere } from "./overlap";

describe("liveBookingOverlapWhere", () => {
  it("matches half-open overlaps of CONFIRMED and unexpired AWAITING_PAYMENT bookings", () => {
    const qIn = new Date("2027-03-01");
    const qOut = new Date("2027-04-01");
    const now = new Date("2027-01-15T00:00:00Z");
    expect(liveBookingOverlapWhere(qIn, qOut, now)).toEqual({
      checkIn: { lt: qOut },
      checkOut: { gt: qIn },
      OR: [
        { status: "CONFIRMED" },
        {
          status: "AWAITING_PAYMENT",
          OR: [{ paymentDeadline: null }, { paymentDeadline: { gt: now } }],
        },
      ],
    });
  });
});
