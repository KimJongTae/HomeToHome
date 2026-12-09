import { describe, expect, it } from "vitest";
import { selectEmailTransport } from "./sender";

describe("selectEmailTransport", () => {
  it("throws in production when RESEND_API_KEY is missing", () => {
    expect(() => selectEmailTransport({ NODE_ENV: "production", EMAIL_FROM: "a@x.com" }))
      .toThrow(/RESEND_API_KEY/);
  });

  it("throws in production when EMAIL_FROM is missing", () => {
    expect(() => selectEmailTransport({ NODE_ENV: "production", RESEND_API_KEY: "re_test" }))
      .toThrow(/EMAIL_FROM/);
  });

  it("uses the console transport outside production without a key", () => {
    expect(selectEmailTransport({ NODE_ENV: "development" }).name).toBe("console");
    expect(selectEmailTransport({ NODE_ENV: "test" }).name).toBe("console");
  });

  it("uses Resend when a key is present", () => {
    expect(
      selectEmailTransport({ NODE_ENV: "production", RESEND_API_KEY: "re_test", EMAIL_FROM: "a@x.com" }).name,
    ).toBe("resend");
    expect(selectEmailTransport({ NODE_ENV: "development", RESEND_API_KEY: "re_test" }).name)
      .toBe("resend");
  });
});
