import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";
import { scheduleLeagues } from "./fixtures-schedule.ts";

/**
 * A league between seasons with last season's games stored (multi-sport
 * scheduling, P10): the page still says when the league is back, and
 * offers the season just played, opening on its last day.
 */
const DAY = 86_400_000;
const HOUR = 3_600_000;

function pastSeason(now: number) {
  const midnight = new Date(now);
  midnight.setUTCHours(7, 0, 0, 0);
  const finalDay = midnight.getTime() - 60 * DAY;
  return { finalDay, dayBefore: finalDay - DAY };
}

async function mockWnbaWithHistory(page: Page): Promise<void> {
  await mockApi(page);
  const now = Date.now();
  const { finalDay, dayBefore } = pastSeason(now);
  const base = scheduleLeagues("wnba").leagues[0];
  await page.route("**/api/sports/leagues?league=wnba", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        leagues: [
          {
            ...base,
            currentSeason: "2026",
            calendar: { kind: "days", days: [dayBefore, finalDay] },
            gamesFrom: new Date(dayBefore + 12 * HOUR).toISOString(),
            gamesTo: new Date(finalDay + 13 * HOUR).toISOString(),
          },
        ],
      }),
    }),
  );
  const game = (id: string, day: number, home: string, away: string, hs: number, as: number) => ({
    providerEventId: id,
    startsAt: Math.floor((day + 12 * HOUR) / 1000),
    status: "final",
    home: { key: `wnba:${home}`, name: home, abbreviation: home.slice(0, 3).toUpperCase() },
    away: { key: `wnba:${away}`, name: away, abbreviation: away.slice(0, 3).toUpperCase() },
    homeScore: hs,
    awayScore: as,
  });
  await page.route("**/api/sports/slate?league=wnba**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        leagues: {
          wnba: {
            league: "wnba",
            provider: "canonical",
            delayed: false,
            fetchedAt: now,
            dataAsOf: now,
            events: [
              game("wnba-f1", dayBefore, "Las Vegas Aces", "New York Liberty", 88, 81),
              game("wnba-f2", finalDay, "New York Liberty", "Las Vegas Aces", 79, 92),
            ],
          },
        },
      }),
    }),
  );
}

async function openWnba(page: Page): Promise<void> {
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "WNBA", exact: true })
    .click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
}

test("between seasons, last season's results open on its final day and step back", async ({
  page,
}) => {
  await mockWnbaWithHistory(page);
  await openWnba(page);
  await expect(page.getByTestId("season-status")).toHaveText("Offseason");
  await expect(page.getByRole("heading", { name: "WNBA is between seasons" })).toBeVisible();
  // Nothing is shown until asked for.
  await expect(page.getByTestId("schedule-game")).toHaveCount(0);
  await expect(page.getByTestId("period-current")).toHaveCount(0);

  const toggle = page.getByTestId("past-results-toggle");
  await expect(toggle).toHaveText("See 2026 season results");
  await toggle.click();
  const results = page.getByTestId("past-results");
  await expect(results).toContainText("2026 season results");
  const games = results.getByTestId("schedule-game");
  await expect(games).toHaveCount(1);
  await expect(games.first()).toContainText("Las Vegas Aces");
  await expect(games.first()).toContainText("92");
  await expect(games.first()).toContainText("Final");
  // The message about the next season stays, and nothing can be traded.
  await expect(page.getByRole("heading", { name: "WNBA is between seasons" })).toBeVisible();
  await expect(page.locator("[data-price-side]")).toHaveCount(0);
  // A finished game is not waiting on a market.
  await expect(results.getByTestId("market-pending")).toHaveCount(0);
  await page.screenshot({ path: "test-results/last-season.png", fullPage: true });

  // The final day is the last step; the day before is one step back.
  await expect(page.getByRole("button", { name: "Next day" })).toBeDisabled();
  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(games).toHaveCount(1);
  await expect(games.first()).toContainText("88");

  await toggle.click();
  await expect(toggle).toHaveText("See 2026 season results");
  await expect(page.getByTestId("schedule-game")).toHaveCount(0);
});

test("a league between seasons with nothing stored offers no results", async ({ page }) => {
  await mockApi(page);
  await openWnba(page);
  await expect(page.getByRole("heading", { name: "WNBA is between seasons" })).toBeVisible();
  await expect(page.getByTestId("past-results-toggle")).toHaveCount(0);
});
