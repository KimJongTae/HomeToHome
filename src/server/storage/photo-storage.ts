export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export type PhotoValidation = "OK" | "TOO_LARGE" | "BAD_TYPE";

export function validatePhoto(file: { size: number; contentType: string }): PhotoValidation {
  if (!Object.hasOwn(EXTENSIONS, file.contentType)) return "BAD_TYPE";
  if (file.size > MAX_PHOTO_BYTES) return "TOO_LARGE";
  return "OK";
}

/** Stored extension for a validated content type. Never derived from a client filename. */
export function extensionFor(contentType: string): string {
  const ext = Object.hasOwn(EXTENSIONS, contentType) ? EXTENSIONS[contentType] : undefined;
  if (!ext) throw new Error(`Unsupported content type: ${contentType}`);
  return ext;
}

export interface PhotoStorage {
  /** Stores already-sanitized bytes under a random key; the key never carries a user id. */
  put(file: { bytes: Uint8Array; contentType: string }): Promise<{ url: string }>;
}

/** Vercel Blob when BLOB_READ_WRITE_TOKEN is set, otherwise the local public/uploads dir. */
export async function getPhotoStorage(): Promise<PhotoStorage> {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { BlobPhotoStorage } = await import("./blob-photo-storage");
    return new BlobPhotoStorage();
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("BLOB_READ_WRITE_TOKEN must be set in production; local photo storage is dev-only");
  }
  const { LocalPhotoStorage } = await import("./local-photo-storage");
  return new LocalPhotoStorage();
}
