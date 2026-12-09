import "server-only";
import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import {
  nextPropertyStatus,
  PropertyRuleError,
  propertyInputSchema,
  type PropertyInput,
} from "@/domain/listing-rules";
import { fromDbDate, type LocalDate } from "@/domain/local-date";
import { ListingError } from "./errors";
import { loadReadiness, lockProperty, MUST_STAY_READY } from "./readiness";

export const MAX_PROPERTY_PHOTOS = 10;
export const MAX_ROOM_PHOTOS = 5;

type Db = PrismaClient | Prisma.TransactionClient;

export type HostPropertyListItem = {
  id: string;
  title: string;
  district: string;
  status: "DRAFT" | "PENDING_REVIEW" | "PUBLISHED" | "REJECTED" | "HIDDEN";
  roomCount: number;
  photoCount: number;
  coverPhoto: string | null;
  reviewNote: string | null;
  updatedAt: Date;
};

export type HostPropertyDetail = {
  id: string;
  title: string;
  description: string;
  address: string;
  district: string;
  lat: number | null;
  lng: number | null;
  genderPolicy: "FEMALE_ONLY" | "MALE_ONLY" | "ANY";
  photos: string[];
  amenities: string[];
  rules: string | null;
  status: HostPropertyListItem["status"];
  reviewNote: string | null;
  rooms: {
    id: string;
    name: string;
    type: "PRIVATE" | "SHARED" | "STUDIO";
    monthlyRentKrw: number;
    depositKrw: number;
    availableFrom: LocalDate;
    maxOccupants: number;
    photos: string[];
    status: string;
    blocks: { id: string; startDate: LocalDate; endDate: LocalDate; reason: string | null }[];
  }[];
};

/** Loads the property's owner and throws NOT_FOUND / FORBIDDEN. */
async function assertOwnsProperty(db: Db, hostProfileId: string, propertyId: string) {
  const p = await db.property.findUnique({ where: { id: propertyId }, select: { hostId: true } });
  if (!p) throw new ListingError("NOT_FOUND");
  if (p.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");
}

export async function createProperty(
  db: PrismaClient,
  hostProfileId: string,
  input: PropertyInput,
): Promise<{ id: string }> {
  const data = propertyInputSchema.parse(input);
  const row = await db.property.create({
    data: {
      hostId: hostProfileId,
      title: data.title,
      description: data.description,
      address: data.address,
      district: data.district,
      lat: data.lat ?? null,
      lng: data.lng ?? null,
      genderPolicy: data.genderPolicy,
      amenities: data.amenities,
      rules: data.rules,
      status: "DRAFT",
    },
    select: { id: true },
  });
  return row;
}

export async function updateProperty(
  db: PrismaClient,
  hostProfileId: string,
  propertyId: string,
  input: PropertyInput,
): Promise<void> {
  const data = propertyInputSchema.parse(input);
  await db.$transaction(async (tx) => {
    await lockProperty(tx, propertyId);
    const current = await tx.property.findUnique({ where: { id: propertyId } });
    if (!current) throw new ListingError("NOT_FOUND");
    if (current.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");
    const lat = data.lat ?? null;
    const lng = data.lng ?? null;
    const locationChanged =
      current.address !== data.address ||
      current.district !== data.district ||
      current.lat !== lat ||
      current.lng !== lng;
    const status = nextPropertyStatus(current.status, "EDIT", { locationChanged });
    await tx.property.updateMany({
      where: { id: propertyId, hostId: hostProfileId },
      data: {
        title: data.title,
        description: data.description,
        address: data.address,
        district: data.district,
        lat,
        lng,
        genderPolicy: data.genderPolicy,
        amenities: data.amenities,
        rules: data.rules,
        status,
      },
    });
  });
}

export async function submitProperty(
  db: PrismaClient,
  hostProfileId: string,
  propertyId: string,
): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockProperty(tx, propertyId);
    const p = await tx.property.findUnique({
      where: { id: propertyId },
      select: { hostId: true, status: true },
    });
    if (!p) throw new ListingError("NOT_FOUND");
    if (p.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");
    const readiness = (await loadReadiness(tx, propertyId)) ?? undefined;
    const status = nextPropertyStatus(p.status, "SUBMIT", { readiness });
    await tx.property.updateMany({
      where: { id: propertyId, hostId: hostProfileId },
      data: { status },
    });
  });
}

export async function setPropertyHidden(
  db: PrismaClient,
  hostProfileId: string,
  propertyId: string,
  hidden: boolean,
): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockProperty(tx, propertyId);
    const p = await tx.property.findUnique({
      where: { id: propertyId },
      select: { hostId: true, status: true },
    });
    if (!p) throw new ListingError("NOT_FOUND");
    if (p.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");
    const status = nextPropertyStatus(p.status, hidden ? "HIDE" : "UNHIDE");
    await tx.property.updateMany({
      where: { id: propertyId, hostId: hostProfileId },
      data: { status },
    });
  });
}

export async function listHostProperties(
  db: PrismaClient,
  hostProfileId: string,
): Promise<HostPropertyListItem[]> {
  const rows = await db.property.findMany({
    where: { hostId: hostProfileId },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { rooms: true } } },
  });
  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    district: p.district,
    status: p.status,
    roomCount: p._count.rooms,
    photoCount: p.photos.length,
    coverPhoto: p.photos[0] ?? null,
    reviewNote: p.reviewNote,
    updatedAt: p.updatedAt,
  }));
}

export async function getHostProperty(
  db: PrismaClient,
  hostProfileId: string,
  propertyId: string,
): Promise<HostPropertyDetail> {
  const p = await db.property.findUnique({
    where: { id: propertyId },
    include: {
      rooms: {
        orderBy: { createdAt: "asc" },
        include: { blocks: { orderBy: { startDate: "asc" } } },
      },
    },
  });
  if (!p) throw new ListingError("NOT_FOUND");
  if (p.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    address: p.address,
    district: p.district,
    lat: p.lat,
    lng: p.lng,
    genderPolicy: p.genderPolicy,
    photos: p.photos,
    amenities: p.amenities,
    rules: p.rules,
    status: p.status,
    reviewNote: p.reviewNote,
    rooms: p.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      monthlyRentKrw: r.monthlyRentKrw,
      depositKrw: r.depositKrw,
      availableFrom: fromDbDate(r.availableFrom),
      maxOccupants: r.maxOccupants,
      photos: r.photos,
      status: r.status,
      blocks: r.blocks.map((b) => ({
        id: b.id,
        startDate: fromDbDate(b.startDate),
        endDate: fromDbDate(b.endDate),
        reason: b.reason,
      })),
    })),
  };
}

const SAFE_LOCAL_PHOTO = /^\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Local `/uploads/<file>` paths, or https URLs whose hostname equals
 * BLOB_PUBLIC_HOSTNAME exactly (our own Vercel Blob store). When the variable is
 * unset, every absolute URL is rejected.
 */
function isAllowedPhotoUrl(url: string): boolean {
  if (SAFE_LOCAL_PHOTO.test(url)) return !url.includes("..");
  const blobHost = process.env.BLOB_PUBLIC_HOSTNAME?.trim().toLowerCase();
  if (!blobHost || !url.startsWith("https://")) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === blobHost;
  } catch {
    return false;
  }
}

/**
 * Replaces the ordered photo list of a property (max 10) or room (max 5).
 * Emptying the property photos of a PENDING_REVIEW or PUBLISHED property throws
 * PropertyRuleError NOT_READY (it would leave a listing without a photo).
 */
export async function setPhotos(
  db: PrismaClient,
  hostProfileId: string,
  target: { propertyId: string } | { roomId: string },
  urls: string[],
): Promise<void> {
  const isProperty = "propertyId" in target;
  const max = isProperty ? MAX_PROPERTY_PHOTOS : MAX_ROOM_PHOTOS;

  if (isProperty) await assertOwnsProperty(db, hostProfileId, target.propertyId);
  else {
    const room = await db.room.findUnique({
      where: { id: target.roomId },
      select: { property: { select: { hostId: true } } },
    });
    if (!room) throw new ListingError("NOT_FOUND");
    if (room.property.hostId !== hostProfileId) throw new ListingError("FORBIDDEN");
  }

  if (urls.length > max) throw new ListingError("PHOTO_LIMIT", `At most ${max} photos`);
  if (!urls.every(isAllowedPhotoUrl)) throw new ListingError("INVALID_PHOTO_URL");

  if (isProperty) {
    await db.$transaction(async (tx) => {
      await lockProperty(tx, target.propertyId);
      if (urls.length === 0) {
        const p = await tx.property.findUnique({
          where: { id: target.propertyId },
          select: { status: true },
        });
        if (p && MUST_STAY_READY.has(p.status)) {
          throw new PropertyRuleError("NOT_READY", "A listing under review or published needs a photo");
        }
      }
      await tx.property.updateMany({
        where: { id: target.propertyId, hostId: hostProfileId },
        data: { photos: urls },
      });
    });
  } else {
    await db.room.updateMany({
      where: { id: target.roomId, property: { hostId: hostProfileId } },
      data: { photos: urls },
    });
  }
}
