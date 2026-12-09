import { describe, expect, it } from "vitest";
import { db } from "./setup";
import { getPublicProperty } from "@/server/search/get-public-property";

const ADDRESS = "123 Secret-ro";

async function mk(status: "PUBLISHED" | "DRAFT") {
  const user = await db.user.create({
    data: { email: `host-${crypto.randomUUID()}@example.com`, isHost: true },
  });
  const host = await db.hostProfile.create({ data: { userId: user.id } });
  const property = await db.property.create({
    data: {
      hostId: host.id, title: "Pub", description: "desc", address: ADDRESS,
      district: "Mapo-gu", lat: 37.556312, lng: 126.922047, status,
      photos: ["/uploads/a.jpg"], amenities: ["wifi"], rules: "No smoking",
    },
  });
  const room = (name: string, rent: number, roomStatus: string) =>
    db.room.create({
      data: {
        propertyId: property.id, name, type: "PRIVATE", monthlyRentKrw: rent,
        depositKrw: 1000000, availableFrom: new Date("2027-03-01"),
        status: roomStatus, maxOccupants: 1, photos: [],
      },
    });
  return { property, room };
}

describe("getPublicProperty", () => {
  it("returns null for a missing property", async () => {
    expect(await getPublicProperty(db, "nope")).toBeNull();
  });

  it("returns null for a non-PUBLISHED property", async () => {
    const { property } = await mk("DRAFT");
    expect(await getPublicProperty(db, property.id)).toBeNull();
  });

  it("includes only ACTIVE rooms, ordered by rent, with LocalDate availability", async () => {
    const { property, room } = await mk("PUBLISHED");
    await room("Pricey", 800000, "ACTIVE");
    await room("Hidden", 100000, "INACTIVE");
    await room("Cheap", 500000, "ACTIVE");
    const res = await getPublicProperty(db, property.id);
    expect(res?.rooms.map((r) => r.name)).toEqual(["Cheap", "Pricey"]);
    expect(res?.rooms[0]?.availableFrom).toBe("2027-03-01");
    expect(res?.property.description).toBe("desc");
    expect(res?.property.amenities).toEqual(["wifi"]);
    expect(res?.property.rules).toBe("No smoking");
    expect(res?.property.photos).toEqual(["/uploads/a.jpg"]);
  });

  it("never exposes the address or the exact coordinates", async () => {
    const { property, room } = await mk("PUBLISHED");
    await room("R", 600000, "ACTIVE");
    const res = await getPublicProperty(db, property.id);
    expect(res?.property.approx).not.toBeNull();
    const json = JSON.stringify(res);
    expect(json).not.toContain(ADDRESS);
    expect(json).not.toContain("37.556312");
    expect(json).not.toContain("126.922047");
    expect(res?.property).not.toHaveProperty("lat");
    expect(res?.property).not.toHaveProperty("lng");
    expect(res?.property).not.toHaveProperty("address");
  });
});
