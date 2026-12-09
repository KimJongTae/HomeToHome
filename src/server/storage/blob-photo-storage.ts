import { put } from "@vercel/blob";
import { extensionFor, type PhotoStorage } from "./photo-storage";

/** Production storage on Vercel Blob; reads BLOB_READ_WRITE_TOKEN from the environment. */
export class BlobPhotoStorage implements PhotoStorage {
  async put(file: { bytes: Uint8Array; contentType: string; ownerUserId: string }) {
    const key = `photos/${file.ownerUserId}/${crypto.randomUUID()}.${extensionFor(file.contentType)}`;
    const blob = await put(key, Buffer.from(file.bytes), {
      access: "public",
      contentType: file.contentType,
      addRandomSuffix: false,
    });
    return { url: blob.url };
  }
}
