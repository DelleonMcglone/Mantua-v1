import { expect, test } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";

/** "Today's League Matches" on a phone: it fits, and each row is a touch target. */
test("today's league matches fit a phone, the NFL first, and open a schedule in one tap", async ({
  page,
}) => {
  await mockMobileApi(page);
  await launchApp(page);
  const rows = page.getByTestId("today-league-matches").getByTestId("today-league");
  await expect(rows).toHaveCount(4);
  for (const row of await rows.all()) {
    expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await expect(rows.nth(0)).toHaveAttribute("data-sport", "nfl");
  // Soccer is the third row, after the NFL and the NBA.
  await rows.nth(2).scrollIntoViewIfNeeded();
  await page.screenshot({
    path: `test-results/phone-today-${String(page.viewportSize()?.width)}.png`,
  });
  await rows.nth(2).click();
  await expect(page.getByRole("list", { name: "Soccer leagues" })).toBeVisible();
});

test("the featured matchup fits a phone and opens its game in one tap", async ({ page }) => {
  await mockMobileApi(page);
  await launchApp(page);
  const card = page.getByTestId("featured-matchup");
  await card.scrollIntoViewIfNeeded();
  const open = card.getByTestId("featured-open");
  expect((await open.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  const width = page.viewportSize()?.width ?? 0;
  for (const part of [open, ...(await card.getByTestId("featured-reason").all())]) {
    const box = await part.boundingBox();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width).toBe(true);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({
    path: `test-results/phone-featured-${String(page.viewportSize()?.width)}.png`,
  });
  await open.click();
  await expect(page.locator("[data-focused='true']")).toContainText("Denver Nuggets");
});

test("on a phone the combo button heads the NFL market page and opens the builder", async ({
  page,
}) => {
  await mockMobileApi(page);
  await launchApp(page);
  await expect(
    page.getByRole("button", { name: "Build a combo across today's games" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "NFL", exact: true }).click();
  const entry = page.getByTestId("combo-entry");
  await expect(entry).toBeVisible();
  expect((await entry.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  const width = page.viewportSize()?.width ?? 0;
  const box = await entry.boundingBox();
  expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width).toBe(true);
  await entry.click();
  await expect(page.getByTestId("combo-builder")).toBeVisible();
});
