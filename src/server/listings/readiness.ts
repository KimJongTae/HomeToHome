import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { PropertyReadiness } from "@/domain/listing-rules";

/** Statuses in which a property must stay ready (pin, >=1 ACTIVE room, >=1 photo). */
export const MUST_STAY_READY = new Set(["PENDING_REVIEW", "PUBLISHED"]);

/** Row lock so concurrent edits / reviews of one property serialize. */
export async function lockProperty(tx: Prisma.TransactionClient, propertyId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Property" WHERE id = ${propertyId} FOR UPDATE`;
}

/**
 * Readiness facts used by both submit and approve. Call inside a transaction after
 * lockProperty. Returns null when the property does not exist.
 */
export async function loadReadiness(
  tx: Prisma.TransactionClient,
  propertyId: string,
): Promise<PropertyReadiness | null> {
  const p = await tx.property.findUnique({
    where: { id: propertyId },
    select: { lat: true, lng: true, photos: true },
  });
  if (!p) return null;
  const activeRoomCount = await tx.room.count({ where: { propertyId, status: "ACTIVE" } });
  return {
    hasLocation: p.lat !== null && p.lng !== null,
    activeRoomCount,
    photoCount: p.photos.length,
  };
}
