export type LatLng = { lat: number; lng: number };

/** Radius (m) of the circle drawn on screen; the real location is always inside it. */
export const APPROX_RADIUS_M = 300;

const MIN_OFFSET_M = 100;
const MAX_OFFSET_M = 250;
const M_PER_DEG_LAT = 111_320;

/** FNV-1a 32-bit, pure JS so it works in browser bundles. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function round5(n: number): number {
  return Math.round(n * 1e5) / 1e5;
}

/**
 * Deterministically shifts a point 100-250m in a seed-derived direction.
 *
 * Security contract: the algorithm and hash are public and unkeyed, so the
 * offset is reversible by anyone who knows the seed.
 * - `seed` MUST contain a server-only secret, e.g. `${secret}:${propertyId}`.
 * - Call this only on the server.
 * - Neither the seed nor the exact coordinates may ever reach a DTO.
 */
export function approximateLocation(exact: LatLng, seed: string): LatLng {
  const angle = (fnv1a(`${seed}|angle`) / 0x1_0000_0000) * 2 * Math.PI;
  const dist =
    MIN_OFFSET_M + (fnv1a(`${seed}|dist`) / 0x1_0000_0000) * (MAX_OFFSET_M - MIN_OFFSET_M);
  const dLat = (dist * Math.cos(angle)) / M_PER_DEG_LAT;
  const dLng =
    (dist * Math.sin(angle)) / (M_PER_DEG_LAT * Math.cos((exact.lat * Math.PI) / 180));
  return { lat: round5(exact.lat + dLat), lng: round5(exact.lng + dLng) };
}
