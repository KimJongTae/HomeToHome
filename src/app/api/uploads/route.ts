import { getSessionUser } from "@/server/auth/session";
import { sniffImageType } from "@/server/storage/sniff-image";
import { getPhotoStorage, validatePhoto } from "@/server/storage/photo-storage";
import { sanitizeImage } from "@/server/storage/sanitize-image";

const MAX_REQUEST_BYTES = 6 * 1024 * 1024;

const json = (body: unknown, status: number) => Response.json(body, { status });

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return json({ error: "UNAUTHORIZED" }, 401);
  if (!user.isHost) return json({ error: "FORBIDDEN" }, 403);

  // Reject oversized bodies before parsing (5MB photo plus multipart overhead).
  const lengthHeader = request.headers.get("content-length");
  const declared = lengthHeader === null ? NaN : Number(lengthHeader);
  if (!Number.isFinite(declared) || declared <= 0) return json({ error: "BAD_REQUEST" }, 400);
  if (declared > MAX_REQUEST_BYTES) return json({ error: "TOO_LARGE" }, 400);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "BAD_REQUEST" }, 400);
  }
  const entries = [...form.entries()];
  const first = entries[0];
  if (entries.length !== 1 || !first || !(first[1] instanceof File)) {
    return json({ error: "BAD_REQUEST" }, 400);
  }
  const file = first[1];

  // Declared size and type are checked before the bytes are read.
  const verdict = validatePhoto({ size: file.size, contentType: file.type });
  if (verdict !== "OK") return json({ error: verdict }, 400);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (sniffImageType(bytes) !== file.type) return json({ error: "BAD_TYPE" }, 400);

  // Re-encode to drop EXIF/GPS and other metadata; undecodable bytes are BAD_TYPE.
  let clean: Uint8Array;
  try {
    clean = await sanitizeImage(bytes, file.type);
  } catch {
    return json({ error: "BAD_TYPE" }, 400);
  }
  try {
    const storage = await getPhotoStorage();
    const { url } = await storage.put({ bytes: clean, contentType: file.type });
    return json({ url }, 200);
  } catch (e) {
    // Log only the error message, never the file bytes.
    console.error("Photo upload failed:", e instanceof Error ? e.message : "unknown error");
    return json({ error: "UPLOAD_FAILED" }, 500);
  }
}
