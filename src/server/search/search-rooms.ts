import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { calculateStay } from "@/domain/pricing";
import { toDbDate } from "@/domain/local-date";
import type { RoomType } from "@/domain/listing-rules";
import type { SearchQuery } from "@/domain/search-query";
import { toPublicPropertySummary, type PublicPropertySummary } from "./public-property";

export const SEARCH_PAGE_SIZE = 20 as const;

export type PublicRoomResult = {
  roomId: string;
  roomName: string;
  roomType: RoomType;
  monthlyRentKrw: number;
  depositKrw: number;
  maxOccupants: number;
  photo: string | null;
  property: PublicPropertySummary;
  stayTotalKrw: number | null;
};

/** Precondition: `query` comes from `parseSearchQuery` (dates already validated). */
export async function searchRooms(
  db: PrismaClient,
  query: SearchQuery,
  now: Date,
): Promise<{ results: PublicRoomResult[]; total: number; page: number; pageSize: 20 }> {
  const property: Prisma.PropertyWhereInput = { status: "PUBLISHED" };
  if (query.district) property.district = query.district;
  if (query.gender) {
    property.genderPolicy = {
      in: query.gender === "female" ? ["FEMALE_ONLY", "ANY"] : ["MALE_ONLY", "ANY"],
    };
  }

  const where: Prisma.RoomWhereInput = { status: "ACTIVE", property };
  if (query.minRent !== undefined || query.maxRent !== undefined) {
    where.monthlyRentKrw = {
      ...(query.minRent !== undefined ? { gte: query.minRent } : {}),
      ...(query.maxRent !== undefined ? { lte: query.maxRent } : {}),
    };
  }
  if (query.roomType) where.type = query.roomType;
  if (query.occupants !== undefined) where.maxOccupants = { gte: query.occupants };

  const { checkIn, checkOut } = query;
  const dated = checkIn !== undefined && checkOut !== undefined;
  if (dated) {
    const qIn = toDbDate(checkIn);
    const qOut = toDbDate(checkOut);
    where.availableFrom = { lte: qIn };
    // Half-open overlap: start < qOut AND end > qIn. Same booking rule as addRoomBlock.
    where.blocks = { none: { startDate: { lt: qOut }, endDate: { gt: qIn } } };
    where.bookings = {
      none: {
        checkIn: { lt: qOut },
        checkOut: { gt: qIn },
        OR: [
          { status: "CONFIRMED" },
          {
            status: "AWAITING_PAYMENT",
            OR: [{ paymentDeadline: null }, { paymentDeadline: { gt: now } }],
          },
        ],
      },
    };
  }

  const page = query.page;
  const [total, rooms] = await Promise.all([
    db.room.count({ where }),
    db.room.findMany({
      where,
      orderBy: [{ monthlyRentKrw: "asc" }, { id: "asc" }],
      skip: (page - 1) * SEARCH_PAGE_SIZE,
      take: SEARCH_PAGE_SIZE,
      select: {
        id: true, name: true, type: true, monthlyRentKrw: true, depositKrw: true,
        maxOccupants: true, photos: true,
        property: {
          select: {
            id: true, title: true, district: true, genderPolicy: true,
            lat: true, lng: true, photos: true,
          },
        },
      },
    }),
  ]);

  const results: PublicRoomResult[] = rooms.map((r) => ({
    roomId: r.id,
    roomName: r.name,
    roomType: r.type,
    monthlyRentKrw: r.monthlyRentKrw,
    depositKrw: r.depositKrw,
    maxOccupants: r.maxOccupants,
    photo: r.photos[0] ?? r.property.photos[0] ?? null,
    property: toPublicPropertySummary(r.property),
    stayTotalKrw: dated
      ? calculateStay({
          checkIn,
          checkOut,
          monthlyRentKrw: r.monthlyRentKrw,
          depositKrw: r.depositKrw,
        }).totalKrw
      : null,
  }));

  return { results, total, page, pageSize: SEARCH_PAGE_SIZE };
}
