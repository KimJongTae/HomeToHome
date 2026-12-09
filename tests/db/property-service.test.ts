import { describe, expect, it, vi } from "vitest";
import { db, seedTwoHosts } from "./setup";
import {
  createProperty, getHostProperty, listHostProperties, setPropertyHidden,
  setPhotos, submitProperty, updateProperty,
} from "@/server/listings/property-service";
import { createRoom, setRoomActive } from "@/server/listings/room-service";
import { ListingError } from "@/server/listings/errors";
import { toDbDate } from "@/domain/local-date";
import { PropertyRuleError } from "@/domain/listing-rules";

const propInput = {
  title: "Cozy", description: "Nice place", address: "1 Hongdae-ro", district: "Mapo-gu",
  genderPolicy: "ANY" as const, amenities: ["wifi"], rules: "no smoking",
};
const roomInput = {
  name: "Room 1", type: "PRIVATE" as const, monthlyRentKrw: 600000, depositKrw: 1000000,
  availableFrom: "2027-03-01", maxOccupants: 1,
};

async function readyProperty(hostProfileId: string) {
  const { id } = await createProperty(db, hostProfileId, { ...propInput, lat: 37.55, lng: 126.92 });
  await createRoom(db, hostProfileId, id, roomInput);
  await setPhotos(db, hostProfileId, { propertyId: id }, ["/uploads/a.jpg"]);
  return id;
}

async function code(p: Promise<unknown>) {
  try { await p; } catch (e) { return (e as { code?: string }).code; }
  return "NO_ERROR";
}

describe("property-service", () => {
  it("creates a DRAFT property", async () => {
    const { hostA } = await seedTwoHosts();
    const { id } = await createProperty(db, hostA.hostProfileId, propInput);
    const row = await db.property.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("DRAFT");
    expect(row.hostId).toBe(hostA.hostProfileId);
  });

  it("forbids host B from touching host A's property", async () => {
    const { hostA, hostB } = await seedTwoHosts();
    const id = await readyProperty(hostA.hostProfileId);
    const b = hostB.hostProfileId;
    expect(await code(updateProperty(db, b, id, propInput))).toBe("FORBIDDEN");
    expect(await code(createRoom(db, b, id, roomInput))).toBe("FORBIDDEN");
    expect(await code(setPhotos(db, b, { propertyId: id }, ["/uploads/x.jpg"]))).toBe("FORBIDDEN");
    expect(await code(submitProperty(db, b, id))).toBe("FORBIDDEN");
    expect(await code(setPropertyHidden(db, b, id, true))).toBe("FORBIDDEN");
    expect(await code(getHostProperty(db, b, id))).toBe("FORBIDDEN");
    expect(await listHostProperties(db, b)).toEqual([]);
  });

  it("returns NOT_FOUND for a missing property", async () => {
    const { hostA } = await seedTwoHosts();
    expect(await code(getHostProperty(db, hostA.hostProfileId, "nope"))).toBe("NOT_FOUND");
  });

  it("submit without photos is NOT_READY; with everything it becomes PENDING_REVIEW", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    const { id } = await createProperty(db, h, { ...propInput, lat: 37.55, lng: 126.92 });
    await createRoom(db, h, id, roomInput);
    await expect(submitProperty(db, h, id)).rejects.toBeInstanceOf(PropertyRuleError);
    expect(await code(submitProperty(db, h, id))).toBe("NOT_READY");
    await setPhotos(db, h, { propertyId: id }, ["/uploads/a.jpg"]);
    await submitProperty(db, h, id);
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING_REVIEW");
  });

  it("submit with only inactive rooms is NOT_READY", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    const { id } = await createProperty(db, h, { ...propInput, lat: 37.55, lng: 126.92 });
    const room = await createRoom(db, h, id, roomInput);
    await setRoomActive(db, h, room.id, false);
    await setPhotos(db, h, { propertyId: id }, ["/uploads/a.jpg"]);
    expect(await code(submitProperty(db, h, id))).toBe("NOT_READY");
  });

  it("editing the address of a PUBLISHED property goes back to PENDING_REVIEW; description only keeps it", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    const id = await readyProperty(h);
    await db.property.update({ where: { id }, data: { status: "PUBLISHED" } });
    const base = { ...propInput, lat: 37.55, lng: 126.92 };
    await updateProperty(db, h, id, { ...base, description: "Changed description" });
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("PUBLISHED");
    await updateProperty(db, h, id, { ...base, description: "Changed description", address: "2 Other-ro" });
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING_REVIEW");
  });

  it("changing coordinates of a PUBLISHED property also triggers review", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    const id = await readyProperty(h);
    await db.property.update({ where: { id }, data: { status: "PUBLISHED" } });
    await updateProperty(db, h, id, { ...propInput, lat: 37.56, lng: 126.92 });
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING_REVIEW");
  });

  it("rejects invalid input before writing", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    await expect(createProperty(db, h, { ...propInput, district: "Nowhere" })).rejects.toThrow();
    expect(await db.property.count()).toBe(0);
  });

  it("hide and unhide a published property", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    const id = await readyProperty(h);
    await db.property.update({ where: { id }, data: { status: "PUBLISHED" } });
    await setPropertyHidden(db, h, id, true);
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("HIDDEN");
    await setPropertyHidden(db, h, id, false);
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("PUBLISHED");
  });

  it("getHostProperty returns LocalDate strings, rooms and blocks, and no bank data", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    const id = await readyProperty(h);
    const room = await db.room.findFirstOrThrow({ where: { propertyId: id } });
    await db.roomBlock.create({
      data: { roomId: room.id, startDate: toDbDate("2027-05-01"), endDate: toDbDate("2027-05-10") },
    });
    const detail = await getHostProperty(db, h, id);
    expect(detail.rooms[0]!.availableFrom).toBe("2027-03-01");
    expect(detail.rooms[0]!.blocks[0]).toMatchObject({ startDate: "2027-05-01", endDate: "2027-05-10" });
    expect(detail.address).toBe("1 Hongdae-ro");
    expect(JSON.stringify(detail)).not.toContain("accountNumberEnc");
    const list = await listHostProperties(db, h);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, status: "DRAFT", roomCount: 1 });
  });

  it("setPhotos limits: property 10, room 5", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    const id = await readyProperty(h);
    const room = await db.room.findFirstOrThrow({ where: { propertyId: id } });
    const urls = (n: number) => Array.from({ length: n }, (_, i) => `/uploads/p${i}.jpg`);
    expect(await code(setPhotos(db, h, { propertyId: id }, urls(11)))).toBe("PHOTO_LIMIT");
    await setPhotos(db, h, { propertyId: id }, urls(10));
    expect(await code(setPhotos(db, h, { roomId: room.id }, urls(6)))).toBe("PHOTO_LIMIT");
    await setPhotos(db, h, { roomId: room.id }, urls(5));
    expect((await db.room.findUniqueOrThrow({ where: { id: room.id } })).photos).toEqual(urls(5));
  });

  it("setPhotos rejects unsafe URLs", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    const id = await readyProperty(h);
    for (const bad of [
      "javascript:alert(1)", "http://example.com/a.jpg", "data:image/png;base64,AAAA",
      "https://evil.example.com/x.jpg", "https://public.blob.vercel-storage.com.evil.com/a.jpg", "https://blob.vercel-storage.com/a.jpg", "/uploads/../secret", "/uploads/a/b.jpg", "//evil.com/a.jpg", "/other/a.jpg", "/uploads/",
    ]) {
      expect(await code(setPhotos(db, h, { propertyId: id }, [bad])), bad).toBe("INVALID_PHOTO_URL");
    }
    await setPhotos(db, h, { propertyId: id }, ["/uploads/ok-1.webp"]);
  });

  it("accepts https photos only from the exact BLOB_PUBLIC_HOSTNAME", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    const id = await readyProperty(h);
    const ours = "https://abc123.public.blob.vercel-storage.com/photos/a.jpg";
    try {
      vi.stubEnv("BLOB_PUBLIC_HOSTNAME", "");
      expect(await code(setPhotos(db, h, { propertyId: id }, [ours])), "unset").toBe("INVALID_PHOTO_URL");

      vi.stubEnv("BLOB_PUBLIC_HOSTNAME", "abc123.public.blob.vercel-storage.com");
      for (const bad of [
        "https://other.public.blob.vercel-storage.com/photos/a.jpg",
        "https://x.abc123.public.blob.vercel-storage.com/a.jpg",
        "https://abc123.public.blob.vercel-storage.com.evil.com/a.jpg",
        "http://abc123.public.blob.vercel-storage.com/a.jpg",
      ]) {
        expect(await code(setPhotos(db, h, { propertyId: id }, [bad])), bad).toBe("INVALID_PHOTO_URL");
      }
      await setPhotos(db, h, { propertyId: id }, [ours, "/uploads/ok-1.webp"]);
      expect((await db.property.findUniqueOrThrow({ where: { id } })).photos).toEqual([ours, "/uploads/ok-1.webp"]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("ListingError is an Error with a code", () => {
    const e = new ListingError("NOT_FOUND");
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBe("NOT_FOUND");
  });

  it("changing only the district of a PUBLISHED property triggers review", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    const id = await readyProperty(h);
    await db.property.update({ where: { id }, data: { status: "PUBLISHED" } });
    await updateProperty(db, h, id, { ...propInput, lat: 37.55, lng: 126.92, district: "Jongno-gu" });
    const row = await db.property.findUniqueOrThrow({ where: { id } });
    expect(row.district).toBe("Jongno-gu");
    expect(row.status).toBe("PENDING_REVIEW");
  });

  it("setPhotos([]) on PUBLISHED or PENDING_REVIEW is NOT_READY; DRAFT, REJECTED and HIDDEN allow it", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    for (const status of ["PUBLISHED", "PENDING_REVIEW"] as const) {
      const id = await readyProperty(h);
      await db.property.update({ where: { id }, data: { status } });
      await expect(setPhotos(db, h, { propertyId: id }, [])).rejects.toBeInstanceOf(PropertyRuleError);
      expect(await code(setPhotos(db, h, { propertyId: id }, [])), status).toBe("NOT_READY");
      expect((await db.property.findUniqueOrThrow({ where: { id } })).photos).toEqual(["/uploads/a.jpg"]);
      // Replacing with a non-empty list is still fine.
      await setPhotos(db, h, { propertyId: id }, ["/uploads/b.jpg"]);
      // Room photos are not part of readiness.
      const room = await db.room.findFirstOrThrow({ where: { propertyId: id } });
      await setPhotos(db, h, { roomId: room.id }, []);
    }
    for (const status of ["DRAFT", "REJECTED", "HIDDEN"] as const) {
      const id = await readyProperty(h);
      await db.property.update({ where: { id }, data: { status } });
      await setPhotos(db, h, { propertyId: id }, []);
      expect((await db.property.findUniqueOrThrow({ where: { id } })).photos, status).toEqual([]);
    }
  });

  it("deactivating the last ACTIVE room of a PUBLISHED or PENDING_REVIEW property is NOT_READY", async () => {
    const { hostA } = await seedTwoHosts();
    const h = hostA.hostProfileId;
    for (const status of ["PUBLISHED", "PENDING_REVIEW"] as const) {
      const id = await readyProperty(h);
      await db.property.update({ where: { id }, data: { status } });
      const first = await db.room.findFirstOrThrow({ where: { propertyId: id } });
      expect(await code(setRoomActive(db, h, first.id, false)), status).toBe("NOT_READY");
      expect((await db.room.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("ACTIVE");
      // With a second active room, one of them may be deactivated.
      const second = await createRoom(db, h, id, { ...roomInput, name: "Room 2" });
      await setRoomActive(db, h, first.id, false);
      expect(await code(setRoomActive(db, h, second.id, false)), status).toBe("NOT_READY");
      await setRoomActive(db, h, first.id, true);
    }
    for (const status of ["DRAFT", "REJECTED", "HIDDEN"] as const) {
      const id = await readyProperty(h);
      await db.property.update({ where: { id }, data: { status } });
      const room = await db.room.findFirstOrThrow({ where: { propertyId: id } });
      await setRoomActive(db, h, room.id, false);
      expect((await db.room.findUniqueOrThrow({ where: { id: room.id } })).status, status).toBe("INACTIVE");
    }
  });

  it("setRoomActive still enforces ownership", async () => {
    const { hostA, hostB } = await seedTwoHosts();
    const id = await readyProperty(hostA.hostProfileId);
    const room = await db.room.findFirstOrThrow({ where: { propertyId: id } });
    expect(await code(setRoomActive(db, hostB.hostProfileId, room.id, false))).toBe("FORBIDDEN");
    expect(await code(setRoomActive(db, hostB.hostProfileId, "nope", false))).toBe("NOT_FOUND");
  });
});
