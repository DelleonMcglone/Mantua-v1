import { expect, test } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * The home page's "Today's League Matches": every league with a game
 * today, the NFL included, as counts, at the top of the page. Each row
 * opens its league. No price.
 */
test("the home page lists every league playing today, the NFL first, and each opens its page", async ({
  page,
}) => {
  await mockApi(page);
  await launchApp(page);
  const section = page.getByTestId("today-league-matches");
  await expect(section).toContainText("Today's League Matches");
  await expect(section).toContainText(
    "Schedules and scores. A game's market shows on its card once it opens.",
  );

  const all = section.getByTestId("today-league");
  // The NFL first, then college basketball as one row and soccer as one
  // row, in the navigation's order.
  await expect(all).toHaveCount(4);
  await expect(all.nth(0)).toContainText("NFL");
  await expect(all.nth(0)).toContainText("2 games");
  await expect(all.nth(0)).toHaveAttribute("data-sport", "nfl");
  const rows = section.locator("[data-testid='today-league']:not([data-sport='nfl'])");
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

  // It is the first thing under the prompt cards, above the featured matchup.
  const sectionTop = (await section.boundingBox())?.y ?? Infinity;
  const featuredTop = (await page.getByTestId("featured-matchup").boundingBox())?.y ?? -1;
  expect(sectionTop).toBeLessThan(featuredTop);
  await expect(section.locator("[data-price-side]")).toHaveCount(0);
  await expect(section).not.toContainText(/%|probab|odds|chance|forecast|pick/i);
  await page.screenshot({ path: "test-results/today-league-matches.png", fullPage: true });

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
  await expect(page.getByTestId("today-league-matches")).toHaveCount(0);

  await page.route("**/api/sports/today**", (route) => route.fulfill({ status: 503, body: "{}" }));
  const failed = page.waitForResponse("**/api/sports/today**");
  await page.reload();
  expect((await failed).status()).toBe(503);
  await expect(page.getByTestId("today-league-matches")).toHaveCount(0);
});
