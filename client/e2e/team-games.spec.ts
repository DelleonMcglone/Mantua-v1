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
    /^D 2-2 \(won 4-3 on penalties\) vs BHA, \w+ \d+$/,
    /^L 96-101 \(2 overtimes\) at MIA, \w+ \d+, neutral site at Mercedes-Benz Arena Berlin$/,
  ]);
  await expect(games.getByTestId("team-upcoming").getByRole("listitem")).toHaveText([
    /^at No\. 12 Chicago Bulls, \w+ \d+, \d{1,2}:\d{2}.*, neutral site at Mercedes-Benz Arena Berlin, on ESPN, ABC, NBA TV$/,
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

test("a team's next game opens its card on the schedule, with its details", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "NBA", exact: true })
    .click();
  const view = page.getByRole("group", { name: "Games or standings" });
  await view.getByRole("button", { name: "Standings" }).click();
  await page.getByRole("button", { name: "Boston Celtics" }).click();

  // Only a game on a step the schedule has is a button: the postponed one,
  // three days out, is past the stored dates and stays plain text.
  // The result from four days back is before them and stays plain text too.
  const links = page.getByTestId("team-game-open");
  await expect(links).toHaveText([/^W 110-99 vs NY, /, /^at No\. 12 Chicago Bulls, /]);
  await links.last().click();

  // The schedule is back, on that game's day, with that game picked out.
  await expect(view.getByRole("button", { name: "Games" })).toHaveAttribute("aria-pressed", "true");
  const focused = page.locator("[data-testid='schedule-game'][data-focused='true']");
  await expect(focused).toHaveCount(1);
  await expect(focused).toContainText("New York Knicks");
  await expect(focused).toBeInViewport();
  await expect(focused.getByTestId("game-details")).toHaveAttribute("aria-expanded", "true");
  await expect(focused.getByTestId("game-facts")).toBeVisible();
  await expect(page.locator("[data-price-side]")).toHaveCount(0);

  // Stepping to another day lets go of the picked game.
  await page.getByRole("button", { name: /previous/i }).click();
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  await expect(page.locator("[data-focused='true']")).toHaveCount(0);
});

test("a team's result opens the card of the game it is from", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "NBA", exact: true })
    .click();
  const view = page.getByRole("group", { name: "Games or standings" });
  await view.getByRole("button", { name: "Standings" }).click();
  await page.getByRole("button", { name: "Boston Celtics" }).click();
  await page.getByTestId("team-results").getByTestId("team-game-open").click();

  await expect(view.getByRole("button", { name: "Games" })).toHaveAttribute("aria-pressed", "true");
  const focused = page.locator("[data-testid='schedule-game'][data-focused='true']");
  await expect(focused).toHaveCount(1);
  await expect(focused).toContainText("Boston Celtics");
  await expect(focused).toContainText("New York Knicks");
  await expect(focused.getByTestId("game-facts")).toBeVisible();
});
