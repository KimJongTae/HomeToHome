import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { seedPendingProperty } from "./helpers/seed";

const ADMIN = "admin-e2e@example.com";

test("admin approves a pending property and it leaves the queue", async ({ page }) => {
  const p = await seedPendingProperty("Approve me");
  await loginAs(page, ADMIN);
  await page.goto("/en/admin/reviews");
  await expect(page.getByRole("link", { name: "Approve me" })).toBeVisible();
  await page.getByRole("link", { name: "Approve me" }).click();

  await expect(page).toHaveURL(new RegExp(`/en/admin/reviews/${p.id}$`));
  await expect(page.getByText("77 Exact-ro, Mapo-gu")).toBeVisible();
  await expect(page.getByText("37.5563")).toBeVisible();
  await expect(page.getByText(p.hostEmail, { exact: true })).toBeVisible();
  await expect(page.getByText("650,000")).toBeVisible();

  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/reviews$/);
  await expect(page.getByRole("link", { name: "Approve me" })).toHaveCount(0);
});

test("a regular user gets the 403 screen", async ({ page }) => {
  await loginAs(page, "plain-e2e@example.com");
  await page.goto("/en/admin/reviews");
  await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
});

test("a rejected property shows the reason to its host", async ({ page, browser }) => {
  const p = await seedPendingProperty("Reject me");
  await loginAs(page, ADMIN);
  await page.goto(`/en/admin/reviews/${p.id}`);

  // A reason is required.
  await page.getByRole("button", { name: "Reject" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/en/admin/reviews/${p.id}$`));

  await page.getByLabel("Note to host").fill("The photos are too blurry.");
  await page.getByRole("button", { name: "Reject" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/reviews$/);
  await expect(page.getByRole("link", { name: "Reject me" })).toHaveCount(0);

  const hostCtx = await browser.newContext({ baseURL: "http://localhost:3100" });
  const hostPage = await hostCtx.newPage();
  await loginAs(hostPage, p.hostEmail);
  await hostPage.goto(`/en/host/properties/${p.id}`);
  await expect(hostPage.getByText("Review note: The photos are too blurry.")).toBeVisible();
  await hostCtx.close();
});
