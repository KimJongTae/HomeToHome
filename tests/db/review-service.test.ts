import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { db, seedTwoHosts } from "./setup";
import { getReviewDetail, listPendingReviews, reviewProperty } from "@/server/admin/review-service";
import { ListingError } from "@/server/listings/errors";

async function seedProperty(
  hostProfileId: string,
  status: "DRAFT" | "PENDING_REVIEW",
  title = "t",
) {
  const p = await db.property.create({
    data: {
      hostId: hostProfileId, title, description: "d", address: "1 Exact-ro", district: "Mapo-gu",
      lat: 37.55, lng: 126.92, photos: ["/uploads/a.jpg"], status,
    },
  });
  await db.room.create({
    data: {
      propertyId: p.id, name: "r", type: "PRIVATE", monthlyRentKrw: 600000,
      depositKrw: 1000000, availableFrom: new Date("2027-03-01"),
    },
  });
  return p.id;
}

async function admin() {
  return (await db.user.create({
    data: { email: `admin-${crypto.randomUUID()}@example.com`, isAdmin: true },
  })).id;
}

async function code(p: Promise<unknown>) {
  try { await p; } catch (e) { return e instanceof ZodError ? "ZOD" : (e as { code?: string }).code; }
  return "NO_ERROR";
}

describe("review-service", () => {
  it("approves a pending property and records the reviewer", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    const adminId = await admin();
    await reviewProperty(db, adminId, id, "APPROVE");
    const row = await db.property.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("PUBLISHED");
    expect(row.reviewedBy).toBe(adminId);
    expect(row.reviewedAt).not.toBeNull();
    expect(row.reviewNote).toBeNull();
  });

  it("stores an optional note on approve", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    await reviewProperty(db, await admin(), id, "APPROVE", "  looks good ");
    expect((await db.property.findUniqueOrThrow({ where: { id } })).reviewNote).toBe("looks good");
  });

  it("rejects a REJECT without a note, writing nothing", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    const adminId = await admin();
    expect(await code(reviewProperty(db, adminId, id, "REJECT"))).toBe("ZOD");
    expect(await code(reviewProperty(db, adminId, id, "REJECT", "   "))).toBe("ZOD");
    expect(await code(reviewProperty(db, adminId, id, "REJECT", "x".repeat(1001)))).toBe("ZOD");
    const row = await db.property.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("PENDING_REVIEW");
    expect(row.reviewedBy).toBeNull();
  });

  it("rejects with a note and stores it", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    const adminId = await admin();
    await reviewProperty(db, adminId, id, "REJECT", "Photos are blurry");
    const row = await db.property.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("REJECTED");
    expect(row.reviewNote).toBe("Photos are blurry");
    expect(row.reviewedBy).toBe(adminId);
    expect(row.reviewedAt).not.toBeNull();
  });

  it("refuses to approve a DRAFT", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "DRAFT");
    expect(await code(reviewProperty(db, await admin(), id, "APPROVE"))).toBe("INVALID_TRANSITION");
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("DRAFT");
  });

  it("throws NOT_FOUND for a missing property", async () => {
    expect(await code(reviewProperty(db, await admin(), "nope", "APPROVE"))).toBe("NOT_FOUND");
    expect(await code(getReviewDetail(db, "nope"))).toBe("NOT_FOUND");
    expect(new ListingError("NOT_FOUND")).toBeInstanceOf(Error);
  });

  it("lists only pending properties, oldest update first, with host email", async () => {
    const { hostA, hostB } = await seedTwoHosts();
    const newer = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW", "newer");
    const older = await seedProperty(hostB.hostProfileId, "PENDING_REVIEW", "older");
    await seedProperty(hostA.hostProfileId, "DRAFT", "draft");
    await db.property.update({ where: { id: older }, data: { title: "older" } });
    await db.$executeRaw`UPDATE "Property" SET "updatedAt" = '2026-01-01' WHERE id = ${older}`;
    const list = await listPendingReviews(db);
    expect(list.map((r) => r.id)).toEqual([older, newer]);
    expect(list[0]!.hostEmail).toMatch(/^hostb-/);
    expect(list[0]!.submittedAt).toBeInstanceOf(Date);
  });

  it("shows admins the exact address, coordinates, rooms and photos", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    const d = await getReviewDetail(db, id);
    expect(d.address).toBe("1 Exact-ro");
    expect([d.lat, d.lng]).toEqual([37.55, 126.92]);
    expect(d.photos).toEqual(["/uploads/a.jpg"]);
    expect(d.rooms[0]).toMatchObject({ monthlyRentKrw: 600000, depositKrw: 1000000, availableFrom: "2027-03-01" });
    expect(d.hostEmail).toMatch(/^hosta-/);
    expect(JSON.stringify(d)).not.toContain("accountNumberEnc");
  });
});
