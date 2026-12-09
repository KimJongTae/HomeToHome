import { describe, expect, it } from "vitest";
import { MAX_PHOTO_BYTES, extensionFor, validatePhoto } from "./photo-storage";

describe("validatePhoto", () => {
  it("accepts exactly 5MB jpeg", () => {
    expect(validatePhoto({ size: 5 * 1024 * 1024, contentType: "image/jpeg" })).toBe("OK");
    expect(MAX_PHOTO_BYTES).toBe(5 * 1024 * 1024);
  });
  it("rejects 1 byte over", () => {
    expect(validatePhoto({ size: 5 * 1024 * 1024 + 1, contentType: "image/png" })).toBe("TOO_LARGE");
  });
  it("rejects gif and other types", () => {
    expect(validatePhoto({ size: 10, contentType: "image/gif" })).toBe("BAD_TYPE");
    expect(validatePhoto({ size: 10, contentType: "text/html" })).toBe("BAD_TYPE");
  });
  it("accepts png and webp", () => {
    expect(validatePhoto({ size: 10, contentType: "image/png" })).toBe("OK");
    expect(validatePhoto({ size: 10, contentType: "image/webp" })).toBe("OK");
  });
  it("derives extension from content type", () => {
    expect(extensionFor("image/jpeg")).toBe("jpg");
    expect(extensionFor("image/png")).toBe("png");
    expect(extensionFor("image/webp")).toBe("webp");
  });
});
