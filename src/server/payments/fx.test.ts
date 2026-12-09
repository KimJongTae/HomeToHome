import { describe, expect, it } from "vitest";
import { centsToUsdString, krwToUsdCents } from "./fx";

describe("fx", () => {
  it("converts KRW to USD cents", () => {
    expect(krwToUsdCents(2380000, 1400)).toBe(170000);
    expect(krwToUsdCents(1000, 1386.5)).toBe(72);
  });
  it("formats cents", () => {
    expect(centsToUsdString(170000)).toBe("1700.00");
    expect(centsToUsdString(5)).toBe("0.05");
  });
  it("rejects bad rates", () => {
    expect(() => krwToUsdCents(1000, 0)).toThrow();
    expect(() => krwToUsdCents(1000, -1)).toThrow();
    expect(() => krwToUsdCents(1000, Number.NaN)).toThrow();
    expect(() => krwToUsdCents(1000, Infinity)).toThrow();
  });
});
