import { toDbDate } from "@/domain/local-date";
import { db } from "./setup";

export const NOW = new Date("2027-02-01T00:00:00Z");

/** PUBLISHED property, ACTIVE room (rent 600000, deposit 1000000, from 2027-03-01, max 2), host + guests. */
export async function seedBookable(guestCount = 3) {
  const mkUser = (label: string, isHost = false) =>
    db.user.create({ data: { email: `${label}-${crypto.randomUUID()}@example.com`, isHost } });
  const hostUser = await mkUser("host", true);
  const otherHostUser = await mkUser("otherhost", true);
  await db.hostProfile.create({ data: { userId: otherHostUser.id } });
  const profile = await db.hostProfile.create({ data: { userId: hostUser.id } });
  const guests = [];
  for (let i = 0; i < guestCount; i++) guests.push(await mkUser(`guest${i}`));
  const property = await db.property.create({
    data: {
      hostId: profile.id, title: "t", description: "d", address: "a", district: "Mapo-gu",
      lat: 37.5, lng: 127, photos: ["/uploads/x.jpg"], status: "PUBLISHED",
    },
  });
  const room = await db.room.create({
    data: {
      propertyId: property.id, name: "r", type: "PRIVATE",
      monthlyRentKrw: 600000, depositKrw: 1000000,
      availableFrom: toDbDate("2027-03-01"), maxOccupants: 2,
    },
  });
  return {
    roomId: room.id, propertyId: property.id,
    hostUserId: hostUser.id, otherHostUserId: otherHostUser.id,
    guestIds: guests.map((g) => g.id) as [string, string, string],
  };
}

export function rawBooking(
  roomId: string, guestId: string, checkIn: string, checkOut: string,
  status: "REQUESTED" | "AWAITING_PAYMENT" | "CONFIRMED" | "CANCELLED" = "REQUESTED",
  extra: { hostResponseDeadline?: Date | null; paymentDeadline?: Date | null } = {},
) {
  return {
    roomId, guestId, status,
    checkIn: toDbDate(checkIn), checkOut: toDbDate(checkOut),
    priceSnapshot: {}, commissionRate: "0.1000",
    hostResponseDeadline: extra.hostResponseDeadline ?? (status === "REQUESTED" ? new Date(NOW.getTime() + 24 * 3600_000) : null),
    paymentDeadline: extra.paymentDeadline ?? null,
  };
}
