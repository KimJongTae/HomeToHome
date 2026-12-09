import { describe, expect, it } from "vitest";
import { sniffImageType } from "./sniff-image";

const bytes = (...n: number[]) => new Uint8Array(n);

describe("sniffImageType", () => {
  it("detects jpeg", () => {
    expect(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0))).toBe("image/jpeg");
  });
  it("detects png", () => {
    expect(sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("image/png");
  });
  it("detects webp", () => {
    const riff = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50];
    expect(sniffImageType(bytes(...riff))).toBe("image/webp");
  });
  it("rejects RIFF that is not WEBP", () => {
    expect(sniffImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45))).toBeNull();
  });
  it("rejects gif", () => {
    expect(sniffImageType(new TextEncoder().encode("GIF89a......"))).toBeNull();
  });
  it("rejects too-short buffers", () => {
    expect(sniffImageType(bytes(0xff, 0xd8))).toBeNull();
    expect(sniffImageType(bytes())).toBeNull();
  });
});
