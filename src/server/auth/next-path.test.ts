import { describe, expect, it } from "vitest";
import { safeNextPath } from "./next-path";

describe("safeNextPath", () => {
  it("keeps same-origin relative paths with query", () => {
    expect(safeNextPath("/ko/host/properties?x=1", "/en")).toBe("/ko/host/properties?x=1");
  });

  it("falls back for missing, absolute, protocol-relative and backslash paths", () => {
    for (const bad of [undefined, null, "", "https://evil.com", "//evil.com", "/\\evil.com", "en"]) {
      expect(safeNextPath(bad, "/en")).toBe("/en");
    }
  });
});
