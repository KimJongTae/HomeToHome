import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptAccountNumber, encryptAccountNumber, maskAccountNumber } from "./account-number";

const key = randomBytes(32).toString("base64");
const plain = "110123455678";

describe("account number encryption", () => {
  it("round-trips", () => {
    expect(decryptAccountNumber(encryptAccountNumber(plain, key), key)).toBe(plain);
  });

  it("uses a fresh IV each time", () => {
    expect(encryptAccountNumber(plain, key)).not.toBe(encryptAccountNumber(plain, key));
  });

  it("has the v1:iv:tag:ciphertext format and hides the plaintext", () => {
    const enc = encryptAccountNumber(plain, key);
    expect(enc).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/);
    expect(enc).not.toContain(plain);
  });

  it("throws when the ciphertext is tampered with", () => {
    const [v, iv, tag, ctB64] = encryptAccountNumber(plain, key).split(":");
    const ct = Buffer.from(ctB64!, "base64");
    ct[0] = ct[0]! ^ 1;
    const tampered = [v, iv, tag, ct.toString("base64")].join(":");
    expect(() => decryptAccountNumber(tampered, key)).toThrow();
  });

  it("throws when the last character of the ciphertext is changed", () => {
    const enc = encryptAccountNumber(plain, key);
    const tampered = enc.slice(0, -2) + (enc.slice(-2, -1) === "A" ? "B" : "A") + enc.slice(-1);
    expect(() => decryptAccountNumber(tampered, key)).toThrow();
  });

  it("throws with a different key", () => {
    const enc = encryptAccountNumber(plain, key);
    expect(() => decryptAccountNumber(enc, randomBytes(32).toString("base64"))).toThrow();
  });

  it("throws when the key is not 32 bytes", () => {
    const short = randomBytes(16).toString("base64");
    expect(() => encryptAccountNumber(plain, short)).toThrow();
    expect(() => decryptAccountNumber(encryptAccountNumber(plain, key), short)).toThrow();
  });

  it("masks all but the last 4 digits", () => {
    expect(maskAccountNumber("110123455678")).toBe("****5678");
  });
});
