import { execFileSync } from "node:child_process";
import "dotenv/config";
import { assertTestDatabase } from "../test-db-guard";

/**
 * Applies pending migrations to the test database (non-destructive).
 * Set SKIP_MIGRATE_DEPLOY=1 to skip (used to demonstrate the RED state).
 */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  // Refuse to migrate anything but a dedicated test database.
  assertTestDatabase(url, process.env.DATABASE_URL);
  if (process.env.SKIP_MIGRATE_DEPLOY === "1") return;
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "inherit",
  });
}
