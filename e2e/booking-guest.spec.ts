import { expect, test, type Page } from "@playwright/test";
import { setAwaitingPayment } from "./helpers/bookings";
import { loginAs } from "./helpers/login";
import { seedPublishedProperty } from "./helpers/seed";

const uid = () => crypto.randomUUID().slice(0, 8);
const TERMS = /I understand the deposit is returned by the host/;

/**
 * Fills the dates on a property page. Retries until the client-side preview reacts, so input
 * typed before hydration is not silently reset.
 */
async function fillDates(page: Page, checkIn: string, checkOut: string) {
  await expect(async () => {
    await page.getByLabel("Check-in").fill(checkIn);
    await page.getByLabel("Check-out").fill(checkOut);
    await expect(page.getByText("Total", { exact: true })).toBeVisible({ timeout: 1000 });
  }).toPass();
}

/** Fills the booking form on a property page and submits it with the terms accepted. */
async function requestBooking(page: Page, propertyId: string, checkIn: string, checkOut: string) {
  await page.goto(`/en/properties/${propertyId}`);
  await fillDates(page, checkIn, checkOut);
  await page.getByLabel("Occupants").selectOption("1");
  await page.getByLabel(TERMS).check();
  await page.getByRole("button", { name: "Request to book" }).click();
  await page.waitForURL(/\/en\/bookings\/[^/?]+$/);
  return new URL(page.url()).pathname.split("/").pop()!;
}

test("guest requests a booking, pays in test mode and sees the confirmed address", async ({ page }) => {
  const title = `Booking Mapo ${uid()}`;
  const seeded = await seedPublishedProperty(title);

  // 1. Anonymous users are sent to sign-in with a return path.
  await page.goto(`/en/properties/${seeded.id}?checkIn=2027-03-15&checkOut=2027-05-24`);
  await page.getByRole("button", { name: "Request to book" }).click();
  await expect(page).toHaveURL(/\/en\/sign-in\?next=/);
  expect(new URL(page.url()).searchParams.get("next")).toContain(`/en/properties/${seeded.id}`);

  // 2. Without the terms checkbox the request is refused; with it, we land on the booking.
  await loginAs(page, `guest-${uid()}@example.com`);
  await page.goto(`/en/properties/${seeded.id}`);
  await fillDates(page, "2027-03-15", "2027-05-24");
  await page.getByLabel("Occupants").selectOption("1");
  await expect(page.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/en/legal/terms");
  await page.getByRole("button", { name: "Request to book" }).click();
  await expect(page.getByText("Please accept the terms and refund policy to continue.")).toBeVisible();
  await page.getByLabel(TERMS).check();
  await page.getByRole("button", { name: "Request to book" }).click();
  await page.waitForURL(/\/en\/bookings\/[^/?]+$/);
  const bookingId = new URL(page.url()).pathname.split("/").pop()!;
  const status = page.getByTestId("booking-status");
  await expect(status).toHaveText("Waiting for host");

  // 5. Before confirmation the exact address is nowhere in the HTML.
  const before = await (await page.request.get(page.url())).text();
  expect(before).not.toContain("123 Secret-ro");

  // 3. The header links to My bookings, which lists the request.
  await page.getByRole("link", { name: "My bookings", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/bookings$/);
  const item = page.getByTestId("booking-item").filter({ hasText: title });
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Waiting for host");
  await expect(item).toContainText("₩2,380,000");

  // 4. Host approval (set in the DB) shows the payment panel.
  await setAwaitingPayment(bookingId, 24 * 3600_000);
  await page.goto(`/en/bookings/${bookingId}`);
  await expect(status).toHaveText("Awaiting payment");
  await expect(page.getByTestId("deadline-countdown")).toContainText(/\d+h \d+m/);
  const awaiting = await (await page.request.get(page.url())).text();
  expect(awaiting).not.toContain("123 Secret-ro");

  const panel = page.getByTestId("pay-panel");
  await expect(panel).toContainText("₩2,380,000");
  await expect(panel).toContainText("≈ US$1,700.00");
  await expect(panel).toContainText("The deposit is returned to you by the host");
  await panel.getByRole("button", { name: "Pay (test mode)" }).click();

  await expect(status).toHaveText("Confirmed");
  await expect(page.getByText("123 Secret-ro")).toBeVisible();
  await expect(page.getByTestId("pay-panel")).toHaveCount(0);
});

test("guest withdraws a pending request", async ({ page }) => {
  const seeded = await seedPublishedProperty(`Withdraw Mapo ${uid()}`);
  await loginAs(page, `guest-${uid()}@example.com`);
  await requestBooking(page, seeded.id, "2027-04-01", "2027-06-01");
  await expect(page.getByTestId("booking-status")).toHaveText("Waiting for host");

  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByTestId("booking-status")).toHaveText("Cancelled");
  await expect(page.getByRole("button", { name: "Withdraw request" })).toHaveCount(0);
});

test("an unpaid booking past its deadline shows Expired without a pay button", async ({ page }) => {
  const title = `Expired Mapo ${uid()}`;
  const seeded = await seedPublishedProperty(title);
  await loginAs(page, `guest-${uid()}@example.com`);
  const bookingId = await requestBooking(page, seeded.id, "2027-04-01", "2027-06-01");

  // Still AWAITING_PAYMENT in the DB, but the deadline has passed.
  await setAwaitingPayment(bookingId, -60_000);
  await page.goto(`/en/bookings/${bookingId}`);
  await expect(page.getByTestId("booking-status")).toHaveText("Expired");
  await expect(page.getByTestId("pay-panel")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Pay/ })).toHaveCount(0);

  await page.goto("/en/bookings");
  await expect(page.getByTestId("booking-item").filter({ hasText: title })).toContainText("Expired");
});

test("legal pages exist for the three policies only", async ({ page }) => {
  for (const slug of ["terms", "privacy", "refund-policy"]) {
    const res = await page.goto(`/en/legal/${slug}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  await page.goto("/en/legal/refund-policy");
  await expect(page.getByText("30 days", { exact: false }).first()).toBeVisible();
  // Unknown slugs render the not-found page (the status may already be 200 once streaming starts).
  await page.goto("/en/legal/cookies");
  await expect(page.getByText("This page could not be found.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(/Terms|Privacy|Refund/);
});
