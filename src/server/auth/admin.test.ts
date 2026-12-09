import { describe, expect, it } from "vitest";
import { isAdminEmail } from "./admin";

describe("isAdminEmail", () => {
  it("matches case-insensitively in a comma-separated list with spaces", () => {
    expect(isAdminEmail("Boss@Example.com", "a@x.com, boss@example.com")).toBe(true);
  });

  it("is false when the env var is missing or empty", () => {
    expect(isAdminEmail("a@x.com", undefined)).toBe(false);
    expect(isAdminEmail("a@x.com", "")).toBe(false);
  });

  it("is false for an email not in the list", () => {
    expect(isAdminEmail("c@x.com", "a@x.com,b@x.com")).toBe(false);
  });

  it("ignores blank entries", () => {
    expect(isAdminEmail("", " , ,")).toBe(false);
  });
});
