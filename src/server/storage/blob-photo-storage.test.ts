import { beforeEach, describe, expect, it, vi } from "vitest";

const put = vi.fn();
vi.mock("@vercel/blob", () => ({ put }));

describe("BlobPhotoStorage", () => {
  beforeEach(() => {
    put.mockReset();
    put.mockImplementation(async (key: string) => ({ url: `https://store.example/${key}` }));
  });

  it("uses photos/<uuid>.<ext> keys that carry no user id", async () => {
    const { BlobPhotoStorage } = await import("./blob-photo-storage");
    await new BlobPhotoStorage().put({ bytes: new Uint8Array([1, 2, 3]), contentType: "image/webp" });
    expect(put).toHaveBeenCalledTimes(1);
    const key = put.mock.calls[0]![0] as string;
    expect(key).toMatch(/^photos\/[0-9a-f-]{36}\.webp$/);
  });
});
