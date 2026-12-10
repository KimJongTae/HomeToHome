import { expect, test } from "@playwright/test";
import { seedPublishedProperty } from "./helpers/seed";

test("search shows a priced card, the detail hides the address and previews the price", async ({ page }) => {
  const title = `Search Mapo ${crypto.randomUUID().slice(0, 8)}`;
  const seeded = await seedPublishedProperty(title);

  // 1. Dated search isolated to Mapo-gu: our card shows rent and the stay total.
  await page.goto("/en/search?checkIn=2027-03-15&checkOut=2027-05-24&district=Mapo-gu");
  const card = page.getByTestId("result-card").filter({ hasText: title });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("₩600,000 / month");
  await expect(card).toContainText("₩2,380,000");

  // 2. The card opens the detail page; neither the HTML nor the RSC payload leaks location.
  await card.getByRole("link").first().click();
  await expect(page).toHaveURL(new RegExp(`/en/properties/${seeded.id}`));
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const html = await (await page.request.get(page.url())).text();
  expect(html).not.toContain("123 Secret-ro");
  expect(html).not.toContain("37.556312");
  expect(html).not.toContain("126.922047");

  // 3. Price preview with dates carried over from the search.
  await expect(page.getByText("2 months + 9 nights")).toBeVisible();
  await expect(page.getByText("₩1,380,000").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Request to book" })).toBeEnabled();

  // Changing the dates by hand also works.
  await page.goto(`/en/properties/${seeded.id}`);
  // Retry until the client preview reacts: input typed before hydration is silently reset.
  await expect(async () => {
    await page.getByLabel("Check-in").fill("2027-03-15");
    await page.getByLabel("Check-out").fill("2027-05-24");
    await expect(page.getByText("2 months + 9 nights")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByLabel("Check-out").fill("2027-03-20");
  await expect(page.getByText("Minimum stay is 1 month")).toBeVisible();
});

test("a too-short stay shows a notice and results ignore the dates", async ({ page }) => {
  const title = `Short Mapo ${crypto.randomUUID().slice(0, 8)}`;
  await seedPublishedProperty(title);
  await page.goto("/en/search?checkIn=2027-03-15&checkOut=2027-04-10&district=Mapo-gu");
  await expect(page.getByText("Minimum stay is 1 month")).toBeVisible();
  const card = page.getByTestId("result-card").filter({ hasText: title });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("₩600,000 / month");
  await expect(card).not.toContainText("Total");
});

test("the Korean search page has Korean filter labels", async ({ page }) => {
  await page.goto("/ko/search");
  await expect(page.getByLabel("체크인")).toBeVisible();
  await expect(page.getByLabel("체크아웃")).toBeVisible();
  await expect(page.getByLabel("지역")).toBeVisible();
  await expect(page.getByLabel("최소 월세")).toBeVisible();
  await expect(page.getByRole("button", { name: "검색" })).toBeVisible();
});
