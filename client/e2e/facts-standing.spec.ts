import { expect, test } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * A game's facts card shows each side's place in the league's stored
 * table when the server sends one (multi-sport scheduling, P13), and the
 * day the table is from. A fact, never a forecast: no price, no chance.
 */
test("the facts card gives each side's place in the table, and none when there is no table", async ({
  page,
}) => {
  await mockApi(page);
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "NBA", exact: true })
    .click();
  const games = page.getByTestId("schedule-game");

  const second = games.nth(1);
  await second.getByTestId("game-details").click();
  const facts = second.getByTestId("game-facts");
  await expect(facts.getByTestId("team-standing")).toHaveText([
    "2nd of 15 in Eastern Conference · 17-8",
    "12th of 15 in Western Conference · 7-18",
  ]);
  await expect(facts).toContainText(/Table places as of \w+ \d+\./);
  await expect(facts).not.toContainText(/%|probab|odds|chance|forecast|pick|favou?rite/i);
  await second.screenshot({ path: "test-results/facts-standing.png" });

  // The first game's facts carry no table line: nothing is shown for it.
  const first = games.first();
  await first.getByTestId("game-details").click();
  await expect(first.getByTestId("game-facts")).toBeVisible();
  await expect(first.getByTestId("team-standing")).toHaveCount(0);
  await expect(first.getByTestId("game-facts")).not.toContainText("Table places");
});
