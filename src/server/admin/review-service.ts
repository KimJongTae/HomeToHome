import "server-only";
import { z } from "zod";
import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import { assertPropertyReady, nextPropertyStatus } from "@/domain/listing-rules";
import { fromDbDate, type LocalDate } from "@/domain/local-date";
import { ListingError } from "@/server/listings/errors";
import { loadReadiness, lockProperty } from "@/server/listings/readiness";

type Db = PrismaClient | Prisma.TransactionClient;

export const MAX_REVIEW_NOTE = 1000;

const rejectNote = z.string().trim().min(1).max(MAX_REVIEW_NOTE);
const approveNote = z.string().trim().max(MAX_REVIEW_NOTE).optional();

export type PendingReview = {
  id: string;
  title: string;
  district: string;
  hostEmail: string;
  /** Last update of the property; a PENDING_REVIEW property is only edited by submitting it. */
  submittedAt: Date;
};

export type ReviewDetail = {
  id: string;
  title: string;
  description: string;
  address: string;
  district: string;
  lat: number | null;
  lng: number | null;
  status: string;
  /** Echoed back by the review form so a decision on a stale view fails with STALE. */
  updatedAt: Date;
  amenities: string[];
  rules: string | null;
  photos: string[];
  hostEmail: string;
  rooms: {
    id: string;
    name: string;
    type: string;
    monthlyRentKrw: number;
    depositKrw: number;
    availableFrom: LocalDate;
    maxOccupants: number;
    status: string;
    photos: string[];
  }[];
};

/** PENDING_REVIEW properties, longest-waiting first. */
export async function listPendingReviews(db: Db): Promise<PendingReview[]> {
  const rows = await db.property.findMany({
    where: { status: "PENDING_REVIEW" },
    orderBy: { updatedAt: "asc" },
    select: {
      id: true, title: true, district: true, updatedAt: true,
      host: { select: { user: { select: { email: true } } } },
    },
  });
  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    district: p.district,
    hostEmail: p.host.user.email,
    submittedAt: p.updatedAt,
  }));
}

/** Everything an admin needs to judge a listing (exact address and pin). Never includes bank data. */
export async function getReviewDetail(db: Db, propertyId: string): Promise<ReviewDetail> {
  const p = await db.property.findUnique({
    where: { id: propertyId },
    select: {
      id: true, title: true, description: true, address: true, district: true,
      lat: true, lng: true, status: true, updatedAt: true, amenities: true, rules: true, photos: true,
      host: { select: { user: { select: { email: true } } } },
      rooms: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!p) throw new ListingError("NOT_FOUND");
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    address: p.address,
    district: p.district,
    lat: p.lat,
    lng: p.lng,
    status: p.status,
    updatedAt: p.updatedAt,
    amenities: p.amenities,
    rules: p.rules,
    photos: p.photos,
    hostEmail: p.host.user.email,
    rooms: p.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      monthlyRentKrw: r.monthlyRentKrw,
      depositKrw: r.depositKrw,
      availableFrom: fromDbDate(r.availableFrom),
      maxOccupants: r.maxOccupants,
      status: r.status,
      photos: r.photos,
    })),
  };
}

/**
 * Approves or rejects a PENDING_REVIEW property and records note, time and reviewer.
 * REJECT needs a trimmed note of 1-1000 characters; APPROVE takes an optional one (blank -> null).
 * Throws, in this order:
 * - ZodError for a bad note (before touching the DB)
 * - ListingError NOT_FOUND for a missing property
 * - ListingError STALE when `expectedUpdatedAt` is given and differs from the locked row
 * - PropertyRuleError INVALID_TRANSITION for any status other than PENDING_REVIEW
 * - PropertyRuleError NOT_READY on APPROVE when the property lacks a pin, an ACTIVE room
 *   or a photo (same rule as submit, see loadReadiness)
 * The caller must have verified that adminUserId is an admin.
 */
export async function reviewProperty(
  db: PrismaClient,
  adminUserId: string,
  propertyId: string,
  decision: "APPROVE" | "REJECT",
  note?: string,
  expectedUpdatedAt?: Date,
): Promise<void> {
  const parsed =
    decision === "REJECT" ? rejectNote.parse(note ?? "") : approveNote.parse(note);
  const reviewNote = parsed ? parsed : null;

  await db.$transaction(async (tx) => {
    await lockProperty(tx, propertyId);
    const p = await tx.property.findUnique({
      where: { id: propertyId },
      select: { status: true, updatedAt: true },
    });
    if (!p) throw new ListingError("NOT_FOUND");
    if (expectedUpdatedAt && expectedUpdatedAt.getTime() !== p.updatedAt.getTime()) {
      throw new ListingError("STALE");
    }
    const status = nextPropertyStatus(p.status, decision);
    if (decision === "APPROVE") {
      assertPropertyReady((await loadReadiness(tx, propertyId)) ?? undefined);
    }
    await tx.property.update({
      where: { id: propertyId },
      data: { status, reviewNote, reviewedAt: new Date(), reviewedBy: adminUserId },
    });
  });
}
