import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { sanitizeImage } from "./sanitize-image";
import { sniffImageType } from "./sniff-image";

const base = (w = 64, h = 48) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 80, b: 40 } } });

async function jpegWithGps(): Promise<Uint8Array> {
  const buf = await base()
    .jpeg()
    .withExif({
      IFD0: { Make: "LeakyPhone" },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "37/1 33/1 2280/100",
        GPSLongitudeRef: "E",
        GPSLongitude: "126/1 55/1 1920/100",
      },
    })
    .toBuffer();
  return new Uint8Array(buf);
}

describe("sanitizeImage", () => {
  it("strips EXIF (including GPS) from a JPEG", async () => {
    const input = await jpegWithGps();
    const before = await sharp(input).metadata();
    expect(before.exif).toBeDefined();
    expect(Buffer.from(before.exif!).includes(Buffer.from("LeakyPhone"))).toBe(true);

    const out = await sanitizeImage(input, "image/jpeg");
    const after = await sharp(out).metadata();
    expect(after.format).toBe("jpeg");
    expect(after.exif).toBeUndefined();
    expect(Buffer.from(out).includes(Buffer.from("LeakyPhone"))).toBe(false);
    expect(sniffImageType(out)).toBe("image/jpeg");
  });

  it("round-trips a PNG as PNG without metadata", async () => {
    const input = new Uint8Array(await base().png().withExif({ IFD0: { Make: "LeakyPhone" } }).toBuffer());
    const out = await sanitizeImage(input, "image/png");
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("png");
    expect(meta.exif).toBeUndefined();
    expect(meta.width).toBe(64);
    expect(sniffImageType(out)).toBe("image/png");
  });

  it("round-trips a WebP as WebP without metadata", async () => {
    const input = new Uint8Array(await base().webp().withExif({ IFD0: { Make: "LeakyPhone" } }).toBuffer());
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const out = await sanitizeImage(input, "image/webp");
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(sniffImageType(out)).toBe("image/webp");
  });

  it("caps the long edge at 2560px without enlarging small images", async () => {
    const big = new Uint8Array(await base(3000, 1000).jpeg().toBuffer());
    const meta = await sharp(await sanitizeImage(big, "image/jpeg")).metadata();
    expect(meta.width).toBe(2560);
    expect(meta.height).toBe(853);

    const small = new Uint8Array(await base(64, 48).jpeg().toBuffer());
    const smallMeta = await sharp(await sanitizeImage(small, "image/jpeg")).metadata();
    expect(smallMeta.width).toBe(64);
  });

  it("applies EXIF orientation to the pixels before dropping it", async () => {
    const input = new Uint8Array(await base(64, 48).jpeg().withMetadata({ orientation: 6 }).toBuffer());
    const meta = await sharp(await sanitizeImage(input, "image/jpeg")).metadata();
    expect(meta.width).toBe(48);
    expect(meta.height).toBe(64);
    expect(meta.orientation).toBeUndefined();
  });

  it("throws on bytes that are not a decodable image", async () => {
    const junk = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
    await expect(sanitizeImage(junk, "image/jpeg")).rejects.toThrow();
  });

  it("throws on an unsupported content type", async () => {
    const input = new Uint8Array(await base().png().toBuffer());
    await expect(sanitizeImage(input, "image/gif")).rejects.toThrow();
  });
});
