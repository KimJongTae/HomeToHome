export type LatLng = { lat: number; lng: number };

/** Two uniform values in [0, 1) that pick the offset direction and distance. */
export type ApproxUniforms = { angleU: number; distU: number };

/** Radius (m) of the circle drawn on screen; the real location is always inside it. */
export const APPROX_RADIUS_M = 300;

const MIN_OFFSET_M = 100;
const MAX_OFFSET_M = 250;
const M_PER_DEG_LAT = 111_320;

function round5(n: number): number {
  return Math.round(n * 1e5) / 1e5;
}

/**
 * Shifts a point 100-250m in the direction picked by `u`.
 * - angle = `u.angleU * 2π`
 * - distance = `100 + u.distU * 150` metres
 * - result rounded to 5 decimals
 *
 * Security contract: this function is public and invertible given `u`.
 * - `u` MUST come from a keyed MAC computed on the server
 *   (see `approxOffset` in `src/server/geo/approx-offset.ts`).
 * - Neither `u` nor the exact coordinates may ever reach a DTO.
 */
export function approximateLocation(exact: LatLng, u: ApproxUniforms): LatLng {
  const angle = u.angleU * 2 * Math.PI;
  const dist = MIN_OFFSET_M + u.distU * (MAX_OFFSET_M - MIN_OFFSET_M);
  const dLat = (dist * Math.cos(angle)) / M_PER_DEG_LAT;
  const dLng =
    (dist * Math.sin(angle)) / (M_PER_DEG_LAT * Math.cos((exact.lat * Math.PI) / 180));
  return { lat: round5(exact.lat + dLat), lng: round5(exact.lng + dLng) };
}
