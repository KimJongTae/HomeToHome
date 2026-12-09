import { getSessionUser } from "@/server/auth/session";
import { getPhotoStorage, validatePhoto } from "@/server/storage/photo-storage";

const json = (body: unknown, status: number) => Response.json(body, { status });

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return json({ error: "UNAUTHORIZED" }, 401);
  if (!user.isHost) return json({ error: "FORBIDDEN" }, 403);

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
  const { url } = await (await getPhotoStorage()).put({
    bytes,
    contentType: file.type,
    ownerUserId: user.id,
  });
  return json({ url }, 200);
}
