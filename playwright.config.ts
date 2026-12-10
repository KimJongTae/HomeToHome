import "dotenv/config";
import { assertTestDatabase } from "./tests/test-db-guard";
import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const testDb = process.env.TEST_DATABASE_URL;
if (!testDb) throw new Error("TEST_DATABASE_URL is not set");
assertTestDatabase(testDb, process.env.DATABASE_URL);

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/en/sign-in`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: "pipe",
    env: {
      DATABASE_URL: testDb,
      BETTER_AUTH_URL: `http://localhost:${PORT}`,
      // Empty on purpose: exercises the console email, null geocoder, local storage
      // and plain coordinate-input fallbacks.
      RESEND_API_KEY: "",
      GOOGLE_MAPS_SERVER_KEY: "",
      NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "",
      BLOB_READ_WRITE_TOKEN: "",
      BLOB_PUBLIC_HOSTNAME: "",
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
      ADMIN_EMAILS: "admin-e2e@example.com",
      // No PayPal keys: the fake provider and its "Pay (test mode)" button are used.
      PAYPAL_CLIENT_ID: "",
      PAYPAL_CLIENT_SECRET: "",
      PAYPAL_WEBHOOK_ID: "",
      // Fixed rate so the estimate is deterministic (₩2,380,000 ≈ US$1,700.00).
      FX_KRW_PER_USD: "1400",
    },
  },
});
