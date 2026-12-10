import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { effectiveStatus, type BookingStatus } from "@/domain/booking-state";
import { compareLocalDate, fromDbDate, todayInSeoul, type LocalDate } from "@/domain/local-date";
import { toPublicPropertySummary, type PublicPropertySummary } from "@/server/search/public-property";

export type GuestBookingListItem = {
  id: string;
  status: BookingStatus;
  checkIn: LocalDate;
  checkOut: LocalDate;
  totalKrw: number;
  property: PublicPropertySummary;
  roomName: string;
  paymentDeadline: Date | null;
  hostResponseDeadline: Date | null;
};

export type GuestBookingDetail = GuestBookingListItem & {
  priceSnapshot: unknown;
  depositKrw: number;
  /** Property.address (a single free-text field). Only set once CONFIRMED/COMPLETED. */
  exactAddress: string | null;
};

export type HostRequestItem = {
  id: string;
  guestName: string | null;
  guestEmail: string;
  propertyTitle: string;
  roomName: string;
  checkIn: LocalDate;
  checkOut: LocalDate;
  occupants: number;
  totalKrw: number;
  hostResponseDeadline: Date | null;
};

export type HostTenantItem = Omit<HostRequestItem, "hostResponseDeadline"> & {
  status: BookingStatus;
};

/** Defensive reader for the Json priceSnapshot column. */
function readMoney(snapshot: unknown, key: "totalKrw" | "depositKrw"): number {
  if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
    const v = (snapshot as Record<string, unknown>)[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return 0;
}

const guestInclude = {
  room: {
    select: {
      name: true,
      property: {
        // address is NOT selected here; it is fetched separately, only when allowed.
        select: { id: true, title: true, district: true, genderPolicy: true, lat: true, lng: true, photos: true },
      },
    },
  },
} as const;

type GuestRow = Awaited<ReturnType<typeof findGuestRows>>[number];

function findGuestRows(db: PrismaClient, where: { guestId: string; id?: string }) {
  return db.booking.findMany({ where, include: guestInclude, orderBy: { checkIn: "desc" } });
}

function toGuestItem(b: GuestRow, now: Date): GuestBookingListItem {
  return {
    id: b.id,
    status: effectiveStatus(
      {
        status: b.status,
        hostResponseDeadline: b.hostResponseDeadline,
        paymentDeadline: b.paymentDeadline,
        checkOut: fromDbDate(b.checkOut),
      },
      now,
    ),
    checkIn: fromDbDate(b.checkIn),
    checkOut: fromDbDate(b.checkOut),
    totalKrw: readMoney(b.priceSnapshot, "totalKrw"),
    // lat/lng go through the mapper, which only emits an approximate point.
    property: toPublicPropertySummary(b.room.property),
    roomName: b.room.name,
    paymentDeadline: b.paymentDeadline,
    hostResponseDeadline: b.hostResponseDeadline,
  };
}

export async function listGuestBookings(
  db: PrismaClient,
  guestUserId: string,
  now: Date,
): Promise<GuestBookingListItem[]> {
  const rows = await findGuestRows(db, { guestId: guestUserId });
  return rows.map((b) => toGuestItem(b, now));
}

export async function getGuestBooking(
  db: PrismaClient,
  guestUserId: string,
  bookingId: string,
  now: Date,
): Promise<GuestBookingDetail | null> {
  const [b] = await findGuestRows(db, { guestId: guestUserId, id: bookingId });
  if (!b) return null;
  const item = toGuestItem(b, now);
  let exactAddress: string | null = null;
  if (item.status === "CONFIRMED" || item.status === "COMPLETED") {
    const p = await db.property.findUnique({ where: { id: b.room.property.id }, select: { address: true } });
    exactAddress = p?.address ?? null;
  }
  return {
    ...item,
    priceSnapshot: b.priceSnapshot,
    depositKrw: readMoney(b.priceSnapshot, "depositKrw"),
    exactAddress,
  };
}

const hostInclude = {
  guest: { select: { name: true, email: true } },
  room: { select: { name: true, property: { select: { title: true } } } },
} as const;

const hostWhere = (hostUserId: string) => ({
  room: { property: { host: { userId: hostUserId } } },
});

type HostRow = Awaited<ReturnType<typeof findHostRows>>[number];

function findHostRows(db: PrismaClient, hostUserId: string, statuses: BookingStatus[]) {
  return db.booking.findMany({
    where: { ...hostWhere(hostUserId), status: { in: statuses } },
    include: hostInclude,
  });
}

const effective = (b: HostRow, now: Date) =>
  effectiveStatus(
    {
      status: b.status,
      hostResponseDeadline: b.hostResponseDeadline,
      paymentDeadline: b.paymentDeadline,
      checkOut: fromDbDate(b.checkOut),
    },
    now,
  );

function toHostBase(b: HostRow) {
  return {
    id: b.id,
    guestName: b.guest.name || null,
    guestEmail: b.guest.email,
    propertyTitle: b.room.property.title,
    roomName: b.room.name,
    checkIn: fromDbDate(b.checkIn),
    checkOut: fromDbDate(b.checkOut),
    occupants: b.occupants,
    totalKrw: readMoney(b.priceSnapshot, "totalKrw"),
  };
}

export async function listHostRequests(
  db: PrismaClient,
  hostUserId: string,
  now: Date,
): Promise<HostRequestItem[]> {
  const rows = await findHostRows(db, hostUserId, ["REQUESTED"]);
  return rows
    .filter((b) => effective(b, now) === "REQUESTED")
    .map((b) => ({ ...toHostBase(b), hostResponseDeadline: b.hostResponseDeadline }))
    .sort(
      (a, b) =>
        (a.hostResponseDeadline?.getTime() ?? Infinity) - (b.hostResponseDeadline?.getTime() ?? Infinity),
    );
}

export async function listHostTenants(
  db: PrismaClient,
  hostUserId: string,
  now: Date,
): Promise<{ current: HostTenantItem[]; upcoming: HostTenantItem[]; past: HostTenantItem[] }> {
  const rows = await findHostRows(db, hostUserId, ["CONFIRMED", "COMPLETED"]);
  const today = todayInSeoul(now);
  const out = { current: [] as HostTenantItem[], upcoming: [] as HostTenantItem[], past: [] as HostTenantItem[] };
  for (const b of rows) {
    const item: HostTenantItem = { ...toHostBase(b), status: effective(b, now) };
    if (compareLocalDate(item.checkIn, today) > 0) out.upcoming.push(item);
    else if (compareLocalDate(today, item.checkOut) < 0) out.current.push(item);
    else out.past.push(item);
  }
  const byIn = (a: HostTenantItem, b: HostTenantItem) => compareLocalDate(a.checkIn, b.checkIn);
  out.current.sort(byIn);
  out.upcoming.sort(byIn);
  out.past.sort((a, b) => byIn(b, a));
  return out;
}
