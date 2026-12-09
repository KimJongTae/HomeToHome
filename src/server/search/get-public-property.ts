import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { RoomType } from "@/domain/listing-rules";
import { fromDbDate, type LocalDate } from "@/domain/local-date";
import { toPublicPropertySummary, type PublicPropertySummary } from "./public-property";

export type PublicPropertyDetail = {
  property: PublicPropertySummary & {
    description: string;
    amenities: string[];
    rules: string | null;
    photos: string[];
  };
  rooms: {
    id: string;
    name: string;
    type: RoomType;
    monthlyRentKrw: number;
    depositKrw: number;
    maxOccupants: number;
    availableFrom: LocalDate;
    photos: string[];
  }[];
};

/**
 * Public detail of a PUBLISHED property with its ACTIVE rooms. Fields are selected
 * explicitly: `address` is never read and the exact lat/lng never leave this function
 * (only the approximate location from toPublicPropertySummary does).
 */
export async function getPublicProperty(
  db: PrismaClient,
  propertyId: string,
): Promise<PublicPropertyDetail | null> {
  const p = await db.property.findFirst({
    where: { id: propertyId, status: "PUBLISHED" },
    select: {
      id: true, title: true, district: true, genderPolicy: true, lat: true, lng: true,
      photos: true, description: true, amenities: true, rules: true,
      rooms: {
        where: { status: "ACTIVE" },
        orderBy: [{ monthlyRentKrw: "asc" }, { id: "asc" }],
        select: {
          id: true, name: true, type: true, monthlyRentKrw: true, depositKrw: true,
          maxOccupants: true, availableFrom: true, photos: true,
        },
      },
    },
  });
  if (!p) return null;
  return {
    property: {
      ...toPublicPropertySummary(p),
      description: p.description,
      amenities: p.amenities,
      rules: p.rules,
      photos: p.photos,
    },
    rooms: p.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      monthlyRentKrw: r.monthlyRentKrw,
      depositKrw: r.depositKrw,
      maxOccupants: r.maxOccupants,
      availableFrom: fromDbDate(r.availableFrom),
      photos: r.photos,
    })),
  };
}
