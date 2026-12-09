import { describe, expect, it } from "vitest";
import { bookingData, db, seedRoom, seedTwoHosts } from "./setup";
import {
  addRoomBlock, createRoom, removeRoomBlock, setRoomActive, updateRoom,
} from "@/server/listings/room-service";
import { createProperty } from "@/server/listings/property-service";

const propInput = {
  title: "Cozy", description: "Nice", address: "1 Hongdae-ro", district: "Mapo-gu",
  genderPolicy: "ANY" as const, amenities: [], rules: "",
};
const roomInput = {
  name: "Room 1", type: "PRIVATE" as const, monthlyRentKrw: 600000, depositKrw: 1000000,
  availableFrom: "2027-03-01", maxOccupants: 1,
};
const now = new Date("2027-02-01T00:00:00Z");

async function code(p: Promise<unknown>) {
  try { await p; } catch (e) { return (e as { code?: string }).code; }
  return "NO_ERROR";
}

async function setup() {
  const { hostA, hostB, guestId } = await seedTwoHosts();
  const { id: propertyId } = await createProperty(db, hostA.hostProfileId, propInput);
  const { id: roomId } = await createRoom(db, hostA.hostProfileId, propertyId, roomInput);
  return { hostA, hostB, guestId, propertyId, roomId, h: hostA.hostProfileId };
}

describe("room-service", () => {
  it("creates a room with the stored LocalDate and ACTIVE status", async () => {
    const { roomId } = await setup();
    const row = await db.room.findUniqueOrThrow({ where: { id: roomId } });
    expect(row.status).toBe("ACTIVE");
    expect(row.availableFrom.toISOString().slice(0, 10)).toBe("2027-03-01");
  });

  it("forbids host B from room operations", async () => {
    const { hostB, roomId } = await setup();
    const b = hostB.hostProfileId;
    expect(await code(updateRoom(db, b, roomId, roomInput))).toBe("FORBIDDEN");
    expect(await code(setRoomActive(db, b, roomId, false))).toBe("FORBIDDEN");
    expect(
      await code(addRoomBlock(db, b, roomId, { startDate: "2027-05-01", endDate: "2027-05-05" }, now)),
    ).toBe("FORBIDDEN");
  });

  it("forbids removing another host's block; NOT_FOUND for missing", async () => {
    const { hostA, hostB, roomId } = await setup();
    const { id } = await addRoomBlock(db, hostA.hostProfileId, roomId, { startDate: "2027-05-01", endDate: "2027-05-05" }, now);
    expect(await code(removeRoomBlock(db, hostB.hostProfileId, id))).toBe("FORBIDDEN");
    expect(await code(removeRoomBlock(db, hostA.hostProfileId, "missing"))).toBe("NOT_FOUND");
    await removeRoomBlock(db, hostA.hostProfileId, id);
    expect(await db.roomBlock.count()).toBe(0);
  });

  it("updates a room and toggles active", async () => {
    const { h, roomId } = await setup();
    await updateRoom(db, h, roomId, { ...roomInput, monthlyRentKrw: 700000 });
    await setRoomActive(db, h, roomId, false);
    const row = await db.room.findUniqueOrThrow({ where: { id: roomId } });
    expect(row.monthlyRentKrw).toBe(700000);
    expect(row.status).toBe("INACTIVE");
    await setRoomActive(db, h, roomId, true);
    expect((await db.room.findUniqueOrThrow({ where: { id: roomId } })).status).toBe("ACTIVE");
  });

  it("rejects invalid room input", async () => {
    const { h, propertyId } = await setup();
    await expect(createRoom(db, h, propertyId, { ...roomInput, monthlyRentKrw: 5 })).rejects.toThrow();
  });

  describe("addRoomBlock vs bookings", () => {
    async function withBooking(status: "CONFIRMED" | "AWAITING_PAYMENT" | "REQUESTED", deadline?: Date) {
      const s = await setup();
      await db.booking.create({
        data: {
          ...bookingData(s.roomId, s.guestId, "2027-03-15", "2027-04-15", status),
          paymentDeadline: deadline ?? null,
        },
      });
      return s;
    }

    it("rejects overlap with a CONFIRMED booking", async () => {
      const { h, roomId } = await withBooking("CONFIRMED");
      expect(
        await code(addRoomBlock(db, h, roomId, { startDate: "2027-04-10", endDate: "2027-04-20" }, now)),
      ).toBe("BLOCK_CONFLICTS_BOOKING");
    });

    it("allows touching boundaries on both sides", async () => {
      const { h, roomId } = await withBooking("CONFIRMED");
      await addRoomBlock(db, h, roomId, { startDate: "2027-04-15", endDate: "2027-04-20" }, now);
      await addRoomBlock(db, h, roomId, { startDate: "2027-03-01", endDate: "2027-03-15" }, now);
    });

    it("allows overlap with an expired AWAITING_PAYMENT, rejects a live one", async () => {
      const past = await withBooking("AWAITING_PAYMENT", new Date("2027-01-31T00:00:00Z"));
      await addRoomBlock(db, past.h, past.roomId, { startDate: "2027-04-10", endDate: "2027-04-20" }, now);
      const live = await withBooking("AWAITING_PAYMENT", new Date("2027-02-02T00:00:00Z"));
      expect(
        await code(addRoomBlock(db, live.h, live.roomId, { startDate: "2027-04-10", endDate: "2027-04-20" }, now)),
      ).toBe("BLOCK_CONFLICTS_BOOKING");
    });

    it("ignores REQUESTED and cancelled bookings", async () => {
      const { h, roomId } = await withBooking("REQUESTED");
      await addRoomBlock(db, h, roomId, { startDate: "2027-04-10", endDate: "2027-04-20" }, now);
      const s = await setup();
      await db.booking.create({
        data: bookingData(s.roomId, s.guestId, "2027-03-15", "2027-04-15", "CANCELLED"),
      });
      await addRoomBlock(db, s.h, s.roomId, { startDate: "2027-04-10", endDate: "2027-04-20" }, now);
    });

    it("CONFIRMED blocks even when its old paymentDeadline has passed", async () => {
      const { h, roomId } = await withBooking("CONFIRMED", new Date("2027-01-31T00:00:00Z"));
      expect(
        await code(addRoomBlock(db, h, roomId, { startDate: "2027-04-10", endDate: "2027-04-20" }, now)),
      ).toBe("BLOCK_CONFLICTS_BOOKING");
    });

    it("treats AWAITING_PAYMENT with a null deadline as blocking", async () => {
      const { h, roomId } = await withBooking("AWAITING_PAYMENT");
      expect(
        await code(addRoomBlock(db, h, roomId, { startDate: "2027-04-10", endDate: "2027-04-20" }, now)),
      ).toBe("BLOCK_CONFLICTS_BOOKING");
    });

    it("rejects overlap with an existing block using BLOCK_CONFLICTS_BOOKING, allows touching", async () => {
      const { h, roomId } = await setup();
      await addRoomBlock(db, h, roomId, { startDate: "2027-06-01", endDate: "2027-06-10" }, now);
      expect(
        await code(addRoomBlock(db, h, roomId, { startDate: "2027-06-05", endDate: "2027-06-15" }, now)),
      ).toBe("BLOCK_CONFLICTS_BOOKING");
      await addRoomBlock(db, h, roomId, { startDate: "2027-06-10", endDate: "2027-06-15" }, now);
    });

    it("rejects invalid ranges", async () => {
      const { h, roomId } = await setup();
      await expect(
        addRoomBlock(db, h, roomId, { startDate: "2027-06-10", endDate: "2027-06-10" }, now),
      ).rejects.toThrow();
    });
  });

  it("seedRoom still works", async () => {
    const s = await seedRoom();
    expect(s.roomId).toBeTruthy();
  });
});
