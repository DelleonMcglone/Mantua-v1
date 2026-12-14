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
