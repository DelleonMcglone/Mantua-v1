import { expect, test } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * The home page's "Today in other leagues" (multi-sport scheduling, P9):
 * the leagues with a schedule and no market that have a game today, as
 * counts, each opening its schedule. No price, and the NFL is not in it.
 */
test("the home page lists the other leagues playing today, and each opens its schedule", async ({
  page,
}) => {
  await mockApi(page);
  await launchApp(page);
  const section = page.getByTestId("today-other-leagues");
  await expect(section).toContainText("Today in other leagues");
  await expect(section).toContainText("Schedules only. No markets yet.");

  const rows = section.getByTestId("today-league");
  // College basketball is one row and soccer is one row, in the navigation's order.
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("NBA");
  await expect(rows.nth(0)).toContainText("6 games");
  await expect(rows.nth(0)).toContainText(/1 live now, next at \d/);
  await expect(rows.nth(1)).toContainText("Soccer");
  await expect(rows.nth(1)).toContainText("12 games");
  await expect(rows.nth(1)).toContainText("Premier League, La Liga and 1 more");
  await expect(rows.nth(1)).toContainText("All finished");
  await expect(rows.nth(2)).toContainText("NCAAB");
  await expect(rows.nth(2)).toContainText("118 games");
  await expect(rows.nth(2)).toContainText("Women, Men");
  await expect(rows.nth(2)).toContainText(/Next at \d/);

  await expect(section.locator("[data-sport='nfl']")).toHaveCount(0);
  await expect(section.locator("[data-price-side]")).toHaveCount(0);
  await expect(section).not.toContainText(/%|probab|odds|chance|forecast|pick/i);
  await page.screenshot({ path: "test-results/today-other-leagues.png", fullPage: true });

  await rows.nth(0).click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
  await expect(page.getByRole("heading", { name: /NBA/ })).toBeVisible();
});

test("with no other league playing, or the read failing, the home page shows no such section", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/sports/today**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"leagues":[]}' }),
  );
  const answered = page.waitForResponse("**/api/sports/today**");
  await launchApp(page);
  await answered;
  await expect(page.getByTestId("today-other-leagues")).toHaveCount(0);

  await page.route("**/api/sports/today**", (route) => route.fulfill({ status: 503, body: "{}" }));
  const failed = page.waitForResponse("**/api/sports/today**");
  await page.reload();
  expect((await failed).status()).toBe(503);
  await expect(page.getByTestId("today-other-leagues")).toHaveCount(0);
});
