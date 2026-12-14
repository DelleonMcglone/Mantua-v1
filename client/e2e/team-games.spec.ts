import { expect, test } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * A team's games from its row of the standings (multi-sport scheduling,
 * P14): the name opens its latest results and next games, and closes
 * again. Stored scores and dates only: no price, no forecast.
 */
test("a team's name in the standings opens its results and next games", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "NBA", exact: true })
    .click();
  await page
    .getByRole("group", { name: "Games or standings" })
    .getByRole("button", { name: "Standings" })
    .click();

  const team = page.getByRole("button", { name: "Boston Celtics" });
  await expect(team).toHaveAttribute("aria-expanded", "false");
  await team.click();
  await expect(team).toHaveAttribute("aria-expanded", "true");
  const games = page.getByTestId("team-games");
  await expect(games).toHaveCount(1);
  await expect(games.getByTestId("team-results").getByRole("listitem")).toHaveText([
    /^W 110-99 vs NY, \w+ \d+$/,
    /^L 96-101 at MIA, \w+ \d+$/,
  ]);
  await expect(games.getByTestId("team-upcoming").getByRole("listitem")).toHaveText([
    /^at Chicago Bulls, \w+ \d+, \d{1,2}:\d{2}/,
    "vs Miami Heat, postponed",
  ]);
  await expect(games).not.toContainText(/%|probab|odds|chance|forecast|pick/i);
  await expect(page.locator("[data-price-side]")).toHaveCount(0);

  // Another team's row takes its place; a team with nothing stored says so.
  await page.getByRole("button", { name: "Second Place Club" }).first().click();
  await expect(team).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("team-games")).toHaveCount(1);
  await expect(page.getByTestId("team-games-empty")).toHaveText(
    "No games are stored for Second Place Club yet.",
  );
  await page.getByRole("button", { name: "Second Place Club" }).first().click();
  await expect(page.getByTestId("team-games")).toHaveCount(0);
});
