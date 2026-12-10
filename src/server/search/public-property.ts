import "server-only";
import type { Property } from "@/generated/prisma/client";
import { approximateLocation, type LatLng } from "@/domain/approximate-location";
import { approxOffset } from "@/server/geo/approx-offset";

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
 * lat/lng must never be added here. The approximate offset is derived from an
 * HMAC keyed with a server-only secret (see approxOffset).
 */
export function toPublicPropertySummary(
  p: Pick<Property, "id" | "title" | "district" | "genderPolicy" | "lat" | "lng" | "photos">,
): PublicPropertySummary {
  const approx =
    p.lat == null || p.lng == null
      ? null
      : approximateLocation({ lat: p.lat, lng: p.lng }, approxOffset(p.id));
  return {
    id: p.id,
    title: p.title,
    district: p.district,
    genderPolicy: p.genderPolicy,
    approx,
    photo: p.photos[0] ?? null,
  };
}
