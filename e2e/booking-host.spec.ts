import { expect, test } from "@playwright/test";
import { seedHostRequests, seedHostUser, setConfirmed } from "./helpers/host-requests";
import { loginAs } from "./helpers/login";

const uid = () => crypto.randomUUID().slice(0, 8);

test("host works the request inbox and sees tenants", async ({ page, browser }) => {
  const seed = await seedHostRequests(`Inbox Mapo ${uid()}`);
  const item = (email: string) => page.getByTestId("request-item").filter({ hasText: email });

  // 5. Another host sees none of these requests.
  const otherCtx = await browser.newContext();
  const otherPage = await otherCtx.newPage();
  await loginAs(otherPage, await seedHostUser());
  await otherPage.goto("/en/host/requests");
  await expect(otherPage.getByText("No pending requests")).toBeVisible();
  await expect(otherPage.getByText(seed.guestEmails.a)).toHaveCount(0);
  await otherCtx.close();

  // 1. Three requests, ordered by response deadline, each with a countdown.
  await loginAs(page, seed.hostEmail);
  await page.goto("/en/host/requests");
  const items = page.getByTestId("request-item");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText(seed.guestEmails.a);
  await expect(items.nth(1)).toContainText(seed.guestEmails.b);
  await expect(items.nth(2)).toContainText(seed.guestEmails.c);
  await expect(items.nth(0).getByTestId("deadline-countdown")).toContainText(/\d+h \d+m/);
  await expect(page.getByRole("link", { name: /Requests/ })).toContainText("3");

  // 2. Approving A removes A and B (B is auto-declined); C stays.
  await item(seed.guestEmails.a).getByRole("button", { name: "Approve" }).click();
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText(seed.guestEmails.c);

  // 3. Declining C empties the inbox.
  await item(seed.guestEmails.c).getByRole("button", { name: "Decline" }).click();
  await expect(page.getByText("No pending requests")).toBeVisible();

  // 4. A confirmed booking appears under Upcoming tenants.
  await setConfirmed(seed.bookingIds.a);
  await page.goto("/en/host/tenants");
  const upcoming = page.getByTestId("tenants-upcoming");
  await expect(upcoming).toContainText(seed.guestEmails.a);
  await expect(upcoming).toContainText("2027-03-15");
  await expect(upcoming).toContainText("2027-05-15");
});
