import { expect, test } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";

/** The table line on a game's facts card fits a phone. */
test("a side's place in the table fits a phone", async ({ page }) => {
  await mockMobileApi(page);
  await launchApp(page);
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "NFL", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Switch sport" })
    .locator("[data-sport-chip='nba']")
    .click();
  const card = page.getByTestId("schedule-game").nth(1);
  await card.getByTestId("game-details").click();
  await expect(card.getByTestId("team-standing").first()).toHaveText(
    "2nd of 15 in Eastern Conference · 17-8",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
