import { expect, test } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";

/** A team's games on a phone: the name is a touch target and the opened
 *  row fits the screen. */
test("a team's games open from the standings on a phone without a sideways scroll", async ({
  page,
}) => {
  await mockMobileApi(page);
  await launchApp(page);
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "NFL", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Switch sport" })
    .locator("[data-sport-chip='nba']")
    .click();
  await page
    .getByRole("group", { name: "Games or standings" })
    .getByRole("button", { name: "Standings" })
    .click();
  const team = page.getByRole("button", { name: "Boston Celtics" });
  expect((await team.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  const nameWidth = (await team.boundingBox())?.width ?? 0;
  await team.click();
  await expect(page.getByTestId("team-upcoming")).toBeVisible();
  // Opening a row does not squeeze the team column.
  expect((await team.boundingBox())?.width).toBe(nameWidth);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({
    path: `test-results/phone-team-games-${String(page.viewportSize()?.width)}.png`,
  });
});
