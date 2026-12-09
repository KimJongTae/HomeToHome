import type { Page } from "@playwright/test";
import pg from "pg";

type Row = { identifier: string; value: string };

/** Newest unexpired magic-link token for the email, read from the test DB. */
async function findMagicToken(email: string, since: Date): Promise<string | null> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<Row>(
      `SELECT identifier, value FROM "Verification"
       WHERE identifier LIKE 'magic-link:%' AND "createdAt" >= $1::timestamp
       ORDER BY "createdAt" DESC`,
      // Column is timestamp without time zone holding UTC; pass UTC text, not a local Date.
      [since.toISOString().replace("Z", "")],
    );
    for (const row of rows) {
      try {
        if ((JSON.parse(row.value) as { email?: string }).email === email) {
          return row.identifier.slice("magic-link:".length);
        }
      } catch {
        // not ours
      }
    }
    return null;
  } finally {
    await client.end();
  }
}

/** Signs in through the magic-link flow: submits the email, then opens the verify URL. */
export async function loginAs(page: Page, email: string): Promise<void> {
  const since = new Date(Date.now() - 5_000);
  await page.goto("/en/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.getByRole("status").waitFor();

  let token: string | null = null;
  const deadline = Date.now() + 15_000;
  while (!token && Date.now() < deadline) {
    token = await findMagicToken(email, since);
    if (!token) await page.waitForTimeout(250);
  }
  if (!token) throw new Error(`No magic-link token found for ${email}`);

  const verify = new URL("/api/auth/magic-link/verify", page.url());
  verify.searchParams.set("token", token);
  verify.searchParams.set("callbackURL", "/en");
  await page.goto(verify.toString());
  await page.waitForURL((u) => !u.pathname.startsWith("/api/"));
}
