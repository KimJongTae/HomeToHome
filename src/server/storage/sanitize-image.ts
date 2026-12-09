import sharp from "sharp";

const MAX_EDGE_PX = 2560;

/**
 * Re-encodes an uploaded photo so no client metadata survives (EXIF incl. GPS,
 * XMP, IPTC, ICC comments). Sharp drops metadata by default; never call
 * `.withMetadata()` / `.keepMetadata()` / `.keepExif()` here.
 * - `.rotate()` bakes the EXIF orientation into the pixels first.
 * - The long edge is capped at 2560px; smaller images are not enlarged.
 * - The output format equals the (already sniffed) input format.
 *
 * Throws when the bytes cannot be decoded or the type is unsupported.
 */
export async function sanitizeImage(bytes: Uint8Array, contentType: string): Promise<Uint8Array> {
  const pipeline = sharp(bytes, { failOn: "error" })
    .rotate()
    .resize({ width: MAX_EDGE_PX, height: MAX_EDGE_PX, fit: "inside", withoutEnlargement: true });
  let out: Buffer;
  switch (contentType) {
    case "image/jpeg":
      out = await pipeline.jpeg({ quality: 85 }).toBuffer();
      break;
    case "image/png":
      out = await pipeline.png().toBuffer();
      break;
    case "image/webp":
      out = await pipeline.webp({ quality: 85 }).toBuffer();
      break;
    default:
      throw new Error(`Unsupported content type: ${contentType}`);
  }
  return new Uint8Array(out);
}
