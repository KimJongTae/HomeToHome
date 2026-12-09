import "server-only";
import { createHmac } from "node:crypto";
import type { ApproxUniforms } from "@/domain/approximate-location";

const TWO_POW_48 = 2 ** 48;

/**
 * Derives the approximate-location uniforms for a property with
 * HMAC-SHA256(key = secret, msg = "approx-location:v1:" + propertyId).
 * - angleU: digest bytes 0-5 as a 48-bit integer / 2^48
 * - distU: digest bytes 6-11 as a 48-bit integer / 2^48
 *
 * The secret defaults to BETTER_AUTH_SECRET. Server-only.
 */
export function approxOffset(
  propertyId: string,
  secret: string | undefined = process.env.BETTER_AUTH_SECRET,
): ApproxUniforms {
  if (!secret) throw new Error("BETTER_AUTH_SECRET is required to compute approximate locations");
  const digest = createHmac("sha256", secret).update(`approx-location:v1:${propertyId}`).digest();
  return {
    angleU: digest.readUIntBE(0, 6) / TWO_POW_48,
    distU: digest.readUIntBE(6, 6) / TWO_POW_48,
  };
}
