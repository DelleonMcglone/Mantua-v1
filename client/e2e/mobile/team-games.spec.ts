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
  // The longest lines (a ranked opponent, a neutral site with its place and
  // a three-network listing) wrap inside the screen.
  const width = page.viewportSize()?.width ?? 0;
  // The longest result also says it went to two overtimes.
  await expect(page.getByTestId("team-results").getByRole("listitem").last()).toContainText(
    "(2 overtimes)",
  );
  // A tie settled on penalties says who went through, inside the screen.
  const pens = page.getByTestId("team-results").getByRole("listitem").nth(1);
  await expect(pens).toContainText("D 2-2 (won 4-3 on penalties) vs BHA");
  const pensBox = await pens.boundingBox();
  expect((pensBox?.x ?? 0) + (pensBox?.width ?? 0)).toBeLessThanOrEqual(width);
  for (const line of [
    page.getByTestId("team-upcoming").getByRole("listitem").first(),
    page.getByTestId("team-results").getByRole("listitem").last(),
  ]) {
    await expect(line).toContainText("neutral site at Mercedes-Benz Arena Berlin");
    const box = await line.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  }
  // Opening a row does not squeeze the team column.
  expect((await team.boundingBox())?.width).toBe(nameWidth);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  // A next game that leads to the schedule is a touch target too.
  const game = page.getByTestId("team-game-open").first();
  expect((await game.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await page.screenshot({
    path: `test-results/phone-team-games-${String(page.viewportSize()?.width)}.png`,
  });
});

test("a team's next game opens its card on the schedule on a phone", async ({ page }) => {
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
  await page.getByRole("button", { name: "Boston Celtics" }).click();
  await page.getByTestId("team-game-open").first().click();
  const focused = page.locator("[data-testid='schedule-game'][data-focused='true']");
  await expect(focused.getByTestId("game-facts")).toBeVisible();
  await expect(focused).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
