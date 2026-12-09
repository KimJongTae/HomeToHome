import { afterEach, describe, expect, it, vi } from "vitest";
import { getPhotoStorage } from "./photo-storage";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getPhotoStorage", () => {
  it("refuses Blob storage without BLOB_PUBLIC_HOSTNAME (its URLs would be rejected on save)", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
    vi.stubEnv("BLOB_PUBLIC_HOSTNAME", "");
    await expect(getPhotoStorage()).rejects.toThrow(/BLOB_PUBLIC_HOSTNAME/);
  });

  it("uses Blob storage when both variables are set", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
    vi.stubEnv("BLOB_PUBLIC_HOSTNAME", "abc.public.blob.vercel-storage.com");
    expect((await getPhotoStorage()).constructor.name).toBe("BlobPhotoStorage");
  });
});
