import { expect, test } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";

/** "Today in other leagues" on a phone: it fits, and each row is a touch target. */
test("today's other leagues fit a phone and open a schedule in one tap", async ({ page }) => {
  await mockMobileApi(page);
  await launchApp(page);
  const rows = page.getByTestId("today-other-leagues").getByTestId("today-league");
  await expect(rows).toHaveCount(3);
  for (const row of await rows.all()) {
    expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await rows.nth(1).scrollIntoViewIfNeeded();
  await page.screenshot({
    path: `test-results/phone-today-${String(page.viewportSize()?.width)}.png`,
  });
  await rows.nth(1).click();
  await expect(page.getByRole("list", { name: "Soccer leagues" })).toBeVisible();
});
