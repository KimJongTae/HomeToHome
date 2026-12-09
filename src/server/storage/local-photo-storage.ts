import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { extensionFor, type PhotoStorage } from "./photo-storage";

/** Dev fallback: writes to public/uploads and serves from /uploads/<uuid>.<ext>. */
export class LocalPhotoStorage implements PhotoStorage {
  constructor(private readonly dir = path.join(process.cwd(), "public", "uploads")) {}

  async put(file: { bytes: Uint8Array; contentType: string; ownerUserId: string }) {
    const name = `${crypto.randomUUID()}.${extensionFor(file.contentType)}`;
    await mkdir(this.dir, { recursive: true });
    await writeFile(path.join(this.dir, name), file.bytes);
    return { url: `/uploads/${name}` };
  }
}
