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

  it("falls back for control characters that browsers strip (tab/newline -> //evil.com)", () => {
    for (const bad of ["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\u0000x", "/x\u007f", "/x\u0085"]) {
      expect(safeNextPath(bad, "/en")).toBe("/en");
    }
  });

  it("falls back for encoded path separators in the path, but allows them in the query", () => {
    for (const bad of ["/%2F/evil.com", "/%2fevil.com", "/%5C/evil.com", "/%5cevil.com"]) {
      expect(safeNextPath(bad, "/en")).toBe("/en");
    }
    expect(safeNextPath("/en/search?next=%2Fko", "/en")).toBe("/en/search?next=%2Fko");
  });

});
