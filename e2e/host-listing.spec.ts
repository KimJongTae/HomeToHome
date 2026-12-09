import path from "node:path";
import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers/login";

test("host registers, lists a property with a room, submits it and blocks dates", async ({ page }) => {
  // 1. Not a host yet: the properties page sends us to registration.
  await loginAs(page, "host-e2e@example.com");
  await page.goto("/en/host/properties");
  await expect(page).toHaveURL(/\/en\/host\/register$/);

  // 2. A server-side validation error keeps what was typed, except the account number.
  await page.getByLabel("Phone number").fill("010-1234-5678");
  await page.getByLabel("Bank").fill("Test Bank");
  await page.getByLabel("Account number").fill("12-34"); // too short after removing dashes
  await page.getByLabel("Account holder").fill("Host E2E");
  await page.getByRole("button", { name: "Register" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Phone number")).toHaveValue("010-1234-5678");
  await expect(page.getByLabel("Bank")).toHaveValue("Test Bank");
  await expect(page.getByLabel("Account holder")).toHaveValue("Host E2E");
  await expect(page.getByLabel("Account number")).toHaveValue("");

  // 3. Registering lands on the properties list.
  await page.getByLabel("Account number").fill("110-123-456789");
  await page.getByRole("button", { name: "Register" }).click();
  await expect(page).toHaveURL(/\/en\/host\/properties$/);

  // 4. New property with a manual pin and one photo.
  await page.getByRole("link", { name: "New property" }).click();
  await expect(page).toHaveURL(/\/en\/host\/properties\/new$/);
  await page.getByLabel("Title").fill("Sunny Mapo home");
  await page.getByLabel("Description").fill("A bright apartment near Hongdae.");
  await page.getByLabel("Address").fill("10 Wausan-ro, Mapo-gu, Seoul");
  await page.getByLabel("District").selectOption("Mapo-gu");
  await page.getByLabel("Gender policy").selectOption("ANY");
  await page.getByLabel("Latitude").fill("37.5563");
  await page.getByLabel("Longitude").fill("126.9220");
  await page.getByRole("button", { name: "Save property" }).click();
  await expect(page).toHaveURL(/\/en\/host\/properties\/[^/]+$/);

  await page
    .getByLabel("Upload photos")
    .setInputFiles(path.join(import.meta.dirname, "fixtures", "room.jpg"));
  await expect(page.getByRole("img", { name: /Photo 1/ })).toBeVisible();
  await page.getByRole("button", { name: "Save photos" }).click();
  await expect(page.getByText("Photos saved.")).toBeVisible();

  // 5. Add a room.
  await page.getByRole("link", { name: "Add room" }).click();
  await page.getByLabel("Room name").fill("Room A");
  await page.getByLabel("Room type").selectOption("PRIVATE");
  await page.getByLabel("Monthly rent (KRW)").fill("600000");
  await page.getByLabel("Deposit (KRW)").fill("1000000");
  await page.getByLabel("Available from").fill("2027-03-01");
  await page.getByLabel("Max occupants").fill("1");
  await page.getByRole("button", { name: "Save room" }).click();
  await expect(page.getByRole("heading", { name: "Room A" })).toBeVisible();

  // 6. Submit for review.
  await page.getByRole("link", { name: "Back to property" }).click();
  // Rent is formatted as localized currency, not a hardcoded " KRW" suffix.
  await expect(page.getByText("₩600,000")).toBeVisible();
  await expect(page.getByText("600,000 KRW")).toHaveCount(0);
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByTestId("property-status")).toHaveText("In review");

  // 7. Block a date range on the room.
  await page.getByRole("link", { name: "Room A" }).click();
  await page.getByLabel("Block from").fill("2027-05-01");
  await page.getByLabel("Block until").fill("2027-05-10");
  await page.getByRole("button", { name: "Add block" }).click();
  await expect(page.getByTestId("block-list")).toContainText("2027-05-01");
  await expect(page.getByTestId("block-list")).toContainText("2027-05-10");

  // 8. An overlapping block is rejected with a message and the typed dates stay.
  await page.getByLabel("Block from").fill("2027-05-05");
  await page.getByLabel("Block until").fill("2027-05-08");
  await page.getByRole("button", { name: "Add block" }).click();
  await expect(
    page.getByText("Those dates overlap a booking or an existing block."),
  ).toBeVisible();
  await expect(page.getByLabel("Block from")).toHaveValue("2027-05-05");
  await expect(page.getByLabel("Block until")).toHaveValue("2027-05-08");
});
