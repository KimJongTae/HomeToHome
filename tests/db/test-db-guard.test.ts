import { describe, expect, it } from "vitest";
import { assertTestDatabase } from "../test-db-guard";

describe("assertTestDatabase", () => {
  it("accepts a separate database whose name contains 'test'", () => {
    expect(() =>
      assertTestDatabase("postgresql://u:p@localhost:5433/hometohome_test", "postgresql://u:p@localhost:5433/hometohome"),
    ).not.toThrow();
  });
  it("rejects the main database URL", () => {
    const url = "postgresql://u:p@localhost:5433/hometohome_test";
    expect(() => assertTestDatabase(url, url)).toThrow(/must differ/);
  });
  it("rejects a database name without 'test'", () => {
    expect(() =>
      assertTestDatabase("postgresql://u:p@localhost:5433/hometohome", undefined),
    ).toThrow(/must contain "test"/);
  });
  it("is the guard the vitest DB setup ran against TEST_DATABASE_URL", () => {
    expect(() => assertTestDatabase(process.env.TEST_DATABASE_URL!, process.env.DATABASE_URL)).not.toThrow();
  });
});
