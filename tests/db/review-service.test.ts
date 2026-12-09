import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { db, seedTwoHosts } from "./setup";
import { getReviewDetail, listPendingReviews, reviewProperty } from "@/server/admin/review-service";
import { ListingError } from "@/server/listings/errors";
import { PropertyRuleError } from "@/domain/listing-rules";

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

  it("APPROVE with a stale updatedAt throws STALE and writes nothing", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    const adminId = await admin();
    const seen = (await db.property.findUniqueOrThrow({ where: { id } })).updatedAt;
    // The host edits the listing after the admin opened it.
    await db.property.update({ where: { id }, data: { title: "changed" } });
    expect(await code(reviewProperty(db, adminId, id, "APPROVE", undefined, seen))).toBe("STALE");
    expect(await code(reviewProperty(db, adminId, id, "REJECT", "no", seen))).toBe("STALE");
    const row = await db.property.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("PENDING_REVIEW");
    expect(row.reviewedBy).toBeNull();
  });

  it("APPROVE with the current updatedAt succeeds", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    const seen = (await db.property.findUniqueOrThrow({ where: { id } })).updatedAt;
    await reviewProperty(db, await admin(), id, "APPROVE", undefined, new Date(seen.toISOString()));
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("PUBLISHED");
  });

  it("APPROVE when the pin was cleared throws NOT_READY", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    await db.property.update({ where: { id }, data: { lat: null, lng: null } });
    await expect(reviewProperty(db, await admin(), id, "APPROVE")).rejects.toBeInstanceOf(PropertyRuleError);
    expect(await code(reviewProperty(db, await admin(), id, "APPROVE"))).toBe("NOT_READY");
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING_REVIEW");
  });

  it("APPROVE with no active rooms throws NOT_READY", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    await db.room.updateMany({ where: { propertyId: id }, data: { status: "INACTIVE" } });
    expect(await code(reviewProperty(db, await admin(), id, "APPROVE"))).toBe("NOT_READY");
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING_REVIEW");
  });

  it("APPROVE with no property photos throws NOT_READY", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    await db.property.update({ where: { id }, data: { photos: [] } });
    expect(await code(reviewProperty(db, await admin(), id, "APPROVE"))).toBe("NOT_READY");
  });

  it("REJECT does not need readiness", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    await db.property.update({ where: { id }, data: { lat: null, lng: null } });
    await reviewProperty(db, await admin(), id, "REJECT", "Pin is missing");
    expect((await db.property.findUniqueOrThrow({ where: { id } })).status).toBe("REJECTED");
  });

  it("detail exposes updatedAt for the staleness check", async () => {
    const { hostA } = await seedTwoHosts();
    const id = await seedProperty(hostA.hostProfileId, "PENDING_REVIEW");
    const d = await getReviewDetail(db, id);
    expect(d.updatedAt).toEqual((await db.property.findUniqueOrThrow({ where: { id } })).updatedAt);
    expect(d.rooms[0]!.status).toBe("ACTIVE");
  });
});
