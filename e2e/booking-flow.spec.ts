import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { loginAs } from "./helpers/login";
import { seedPublishedProperty } from "./helpers/seed";

const uid = () => crypto.randomUUID().slice(0, 8);
const TERMS = /I understand the deposit is returned by the host/;

async function withDb<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function fillDates(page: Page, checkIn: string, checkOut: string) {
  await expect(async () => {
    await page.getByLabel("Check-in").fill(checkIn);
    await page.getByLabel("Check-out").fill(checkOut);
    await expect(page.getByText("Total", { exact: true })).toBeVisible({ timeout: 1000 });
  }).toPass();
}

test("full flow: request, host approval, test-mode payment, payouts and emails", async ({ browser, request }) => {
  const title = `Flow Mapo ${uid()}`;
  const seeded = await seedPublishedProperty(title);
  const guestEmail = `flow-guest-${uid()}@example.com`;

  const guestCtx = await browser.newContext();
  const hostCtx = await browser.newContext();
  try {
    const guest = await guestCtx.newPage();
    const host = await hostCtx.newPage();

    // 1. Guest requests a booking.
    await loginAs(guest, guestEmail);
    await guest.goto(`/en/properties/${seeded.id}`);
    await fillDates(guest, "2027-03-15", "2027-05-24");
    await guest.getByLabel("Occupants").selectOption("1");
    await guest.getByLabel(TERMS).check();
    await guest.getByRole("button", { name: "Request to book" }).click();
    await guest.waitForURL(/\/en\/bookings\/[^/?]+$/);
    const bookingId = new URL(guest.url()).pathname.split("/").pop()!;
    const status = guest.getByTestId("booking-status");
    await expect(status).toHaveText("Waiting for host");

    // 2. Host approves from the request inbox.
    await loginAs(host, seeded.hostEmail);
    await host.goto("/en/host/requests");
    const item = host.getByTestId("request-item").filter({ hasText: guestEmail });
    await expect(item).toHaveCount(1);
    await item.getByRole("button", { name: "Approve" }).click();
    await expect(host.getByTestId("request-item").filter({ hasText: guestEmail })).toHaveCount(0);

    // 3. Guest pays in test mode.
    await guest.goto(`/en/bookings/${bookingId}`);
    await expect(status).toHaveText("Awaiting payment");
    await guest.getByTestId("pay-panel").getByRole("button", { name: "Pay (test mode)" }).click();

    // 4. Confirmed, and the address is revealed.
    await expect(status).toHaveText("Confirmed");
    await expect(guest.getByText("123 Secret-ro")).toBeVisible();

    // 5. The host sees the tenant under Upcoming.
    await host.goto("/en/host/tenants");
    const upcoming = host.getByTestId("tenants-upcoming");
    await expect(upcoming).toContainText(guestEmail);
    await expect(upcoming).toContainText("2027-03-15");

    // 6. Three payouts; payouts plus commission add up to the total.
    const payouts = await withDb(async (c) => {
      const { rows } = await c.query<{ payoutKrw: number; commissionKrw: number }>(
        `SELECT "payoutKrw", "commissionKrw" FROM "Payout" WHERE "bookingId" = $1`,
        [bookingId],
      );
      return rows;
    });
    expect(payouts).toHaveLength(3);
    const sum = payouts.reduce((s, p) => s + p.payoutKrw + p.commissionKrw, 0);
    expect(sum).toBe(2_380_000);

    // 7. Emails were logged: a request, an approval and two confirmations (guest and host).
    await expect(async () => {
      const kinds = await withDb(async (c) => {
        const { rows } = await c.query<{ kind: string; n: number }>(
          `SELECT kind, count(*)::int AS n FROM "EmailLog" WHERE "bookingId" = $1 GROUP BY kind`,
          [bookingId],
        );
        return Object.fromEntries(rows.map((r) => [r.kind, r.n]));
      });
      expect(kinds.BOOKING_REQUESTED).toBeGreaterThanOrEqual(1);
      expect(kinds.BOOKING_APPROVED).toBe(1);
      expect(kinds.BOOKING_CONFIRMED).toBe(2);
    }).toPass();

    // 8. The scheduler tick is open in dev and returns JSON.
    const tick = await request.get("/api/cron/tick");
    expect(tick.status()).toBe(200);
    expect(typeof (await tick.json())).toBe("object");
  } finally {
    await guestCtx.close();
    await hostCtx.close();
  }
});
