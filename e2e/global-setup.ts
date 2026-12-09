import { execFileSync } from "node:child_process";
import "dotenv/config";
import pg from "pg";

// Same list as tests/db/setup.ts. Never touches DATABASE_URL's database.
const TABLES = [
  "Session", "Account", "Verification",
  "EmailLog", "WebhookEvent", "Refund", "Payout", "Payment", "Booking",
  "RoomBlock", "Room", "Property", "HostProfile", "User", "PolicySetting",
];

export default async function globalSetup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  if (url === process.env.DATABASE_URL) {
    throw new Error("TEST_DATABASE_URL must differ from DATABASE_URL");
  }
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "inherit",
  });
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      `TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`,
    );
  } finally {
    await client.end();
  }
}
