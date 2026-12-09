import type { Property } from "@/generated/prisma/client";
import { approximateLocation, type LatLng } from "@/domain/approximate-location";

export type PublicPropertySummary = {
  id: string;
  title: string;
  district: string;
  genderPolicy: Property["genderPolicy"];
  approx: LatLng | null;
  photo: string | null;
};

/**
 * Public DTO for a property. Fields are picked explicitly: address and exact
 * lat/lng must never be added here. The approximate location is seeded with a
 * server-only secret (see approximateLocation's security contract).
 */
export function toPublicPropertySummary(
  p: Pick<Property, "id" | "title" | "district" | "genderPolicy" | "lat" | "lng" | "photos">,
): PublicPropertySummary {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is required to compute approximate locations");
  const approx =
    p.lat == null || p.lng == null
      ? null
      : approximateLocation({ lat: p.lat, lng: p.lng }, `${secret}:${p.id}`);
  return {
    id: p.id,
    title: p.title,
    district: p.district,
    genderPolicy: p.genderPolicy,
    approx,
    photo: p.photos[0] ?? null,
  };
}
