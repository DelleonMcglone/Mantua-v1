import { expect, test } from "@playwright/test";
import { scheduleFeatured } from "./fixtures-schedule.ts";
import { launchApp, mockApi } from "./harness.ts";

/**
 * The home page's Featured Matchup: one game a day from any league, under
 * Today's League Matches, saying why it was chosen. It opens the game.
 * Facts only: no price.
 */
test("the featured matchup shows one game, says why, and opens it on its schedule", async ({
  page,
}) => {
  await mockApi(page);
  await launchApp(page);
  const card = page.getByTestId("featured-matchup");
  await expect(card).toContainText("Featured Matchup");
  await expect(card).toContainText("NBA");
  // Visitors first outside soccer.
  await expect(card.getByTestId("featured-open")).toHaveText(/Miami Heat.*Denver Nuggets/s);
  await expect(card.getByTestId("featured-time")).toHaveText(/\d{1,2}:\d{2}/);
  await expect(card).toContainText("on ESPN");
  // Each team's record from its table, visitors first.
  await expect(card.getByTestId("featured-record")).toHaveText(["19-8", "21-5"]);
  await expect(card.getByTestId("featured-reason")).toHaveText([
    "Primetime on national TV",
    "Top of the table",
  ]);
  await expect(card).not.toContainText(/%|probab|odds|chance|forecast|pick/i);
  await expect(card.locator("[data-price-side]")).toHaveCount(0);

  // Under Today's League Matches; the NFL board is gone from the home page.
  const leaguesTop = (await page.getByTestId("today-league-matches").boundingBox())?.y ?? Infinity;
  expect(leaguesTop).toBeLessThan((await card.boundingBox())?.y ?? -1);
  await expect(page.getByText("View markets →")).toHaveCount(0);

  await card.getByTestId("featured-open").click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
  await expect(page.locator("[data-focused='true']")).toContainText("Denver Nuggets");
});

test("a featured soccer game opens its competition with the game in view", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/sports/featured**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(scheduleFeatured("epl")),
    }),
  );
  await launchApp(page);
  const card = page.getByTestId("featured-matchup");
  // Soccer lists the home side first.
  await expect(card.getByTestId("featured-open")).toHaveText(/Liverpool.*Everton/s);
  await card.getByTestId("featured-open").click();
  await expect(page.getByRole("heading", { name: /Premier League/ })).toBeVisible();
  await expect(page.locator("[data-focused='true']")).toContainText("Liverpool");
});

test("with no game to feature, or the read failing, there is no featured card", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/sports/featured**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"featured":null}' }),
  );
  const answered = page.waitForResponse("**/api/sports/featured**");
  await launchApp(page);
  await answered;
  await expect(page.getByTestId("today-league-matches")).toBeVisible();
  await expect(page.getByTestId("featured-matchup")).toHaveCount(0);

  await page.route("**/api/sports/featured**", (route) =>
    route.fulfill({ status: 503, body: "{}" }),
  );
  const failed = page.waitForResponse("**/api/sports/featured**");
  await page.reload();
  expect((await failed).status()).toBe(503);
  await expect(page.getByTestId("featured-matchup")).toHaveCount(0);
});
