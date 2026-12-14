import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * Standings on a schedule league's page (multi-sport scheduling, P12): a
 * Games or Standings switch, each sport's own columns, one conference at
 * a time where there are many, and a plain message where none is stored.
 * Stored figures only: no price, no forecast.
 */
async function openLeague(page: Page, name: string): Promise<void> {
  await mockApi(page);
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name, exact: true })
    .click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
}

const view = (page: Page) => page.getByRole("group", { name: "Games or standings" });

test("a league's standings show its tables in order, and the games come back", async ({ page }) => {
  await openLeague(page, "NBA");
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  await view(page).getByRole("button", { name: "Standings" }).click();

  // The games and their step control give way to the tables.
  await expect(page.getByTestId("schedule-game")).toHaveCount(0);
  await expect(page.getByTestId("period-current")).toHaveCount(0);
  await expect(page.getByTestId("standings-season")).toHaveText("2026-27");
  await expect(page.getByTestId("standings")).toContainText(/Updated \w+ \d+/);
  const groups = page.getByTestId("standings-group");
  await expect(groups).toHaveCount(2);
  await expect(groups.first().getByRole("heading")).toHaveText("Eastern Conference");
  await expect(groups.first().getByRole("columnheader")).toHaveText([
    "Place",
    "Team",
    "W",
    "L",
    "Pct",
    "GB",
    "Strk",
  ]);
  const top = groups.first().getByTestId("standings-row").first();
  await expect(top).toContainText("Boston Celtics");
  await expect(top.getByRole("cell")).toHaveText(["1", "17", "8", ".680", "-", "W5"]);
  await expect(page.getByTestId("standings")).not.toContainText(
    /%|probab|odds|chance|forecast|pick/i,
  );
  await expect(page.locator("[data-price-side]")).toHaveCount(0);
  await page.screenshot({ path: "test-results/standings-nba.png", fullPage: true });

  await view(page).getByRole("button", { name: "Games" }).click();
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  await expect(page.getByTestId("standings")).toHaveCount(0);
});

test("soccer ranks by points with draws, and hockey with overtime losses", async ({ page }) => {
  await openLeague(page, "NHL");
  await view(page).getByRole("button", { name: "Standings" }).click();
  await expect(page.getByTestId("standings-group").first().getByRole("columnheader")).toHaveText([
    "Place",
    "Team",
    "GP",
    "W",
    "L",
    "OTL",
    "Pts",
  ]);

  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "Soccer" })
    .click();
  await page
    .getByRole("list", { name: "Soccer leagues" })
    .getByRole("button", { name: /Premier League/ })
    .click();
  await view(page).getByRole("button", { name: "Standings" }).click();
  const table = page.getByTestId("standings-group");
  await expect(table).toHaveCount(1);
  await expect(table.getByRole("columnheader")).toHaveText([
    "Place",
    "Team",
    "P",
    "W",
    "D",
    "L",
    "GD",
    "Pts",
  ]);
  await expect(table.getByTestId("standings-row").first().getByRole("cell")).toHaveText([
    "1",
    "29",
    "17",
    "4",
    "8",
    "+13",
    "55",
  ]);
});

test("college shows one conference at a time, and a league with none stored says so", async ({
  page,
}) => {
  await openLeague(page, "NCAAB");
  await view(page).getByRole("button", { name: "Standings" }).click();
  // The national poll is the first table: places and records, no win share.
  const poll = page.getByTestId("standings-group");
  await expect(poll).toHaveCount(1);
  await expect(poll.getByRole("heading")).toHaveText("AP Top 25 (Week 6)");
  // The last column is the place held in the poll before; "NR" is not ranked.
  await expect(poll.getByRole("columnheader")).toHaveText(["Place", "Team", "W", "L", "Last"]);
  await expect(poll.getByTestId("standings-row").first().getByRole("cell")).toHaveText([
    "1",
    "10",
    "0",
    "3",
  ]);
  await expect(poll.getByTestId("standings-row").last().getByRole("cell").last()).toHaveText("NR");
  await expect(poll.getByTestId("standings-row").first()).toContainText("Houston Cougars");
  await expect(page.getByTestId("standings")).not.toContainText(
    /%|probab|odds|chance|forecast|pick/i,
  );
  await page.screenshot({ path: "test-results/standings-ncaab-poll.png", fullPage: true });
  await page.getByTestId("standings-group-select").selectOption("America East Conference");
  await expect(page.getByTestId("standings-group").getByRole("columnheader")).toHaveText([
    "Place",
    "Team",
    "W",
    "L",
    "Pct",
    "GB",
    "Strk",
  ]);
  // No ranked team in this conference: no poll place beside a name.
  await expect(page.getByTestId("standings-poll-place")).toHaveCount(0);
  await page.getByTestId("standings-group-select").selectOption("Big Ten Conference");
  await expect(page.getByTestId("standings-group")).toHaveCount(1);
  await expect(page.getByTestId("standings-row").first()).toContainText("Purdue Boilermakers");
  // Purdue is second in the poll: its conference row says so, and only its row.
  await expect(page.getByTestId("standings-poll-place")).toHaveCount(1);
  await expect(
    page.getByTestId("standings-row").first().getByTestId("standings-poll-place"),
  ).toHaveText("Ranked 2");

  // Between seasons, with no table stored: a plain message, and the way back.
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "WNBA", exact: true })
    .click();
  await view(page).getByRole("button", { name: "Standings" }).click();
  await expect(page.getByTestId("standings-empty")).toContainText("No WNBA standings yet");
  await view(page).getByRole("button", { name: "Games" }).click();
  await expect(page.getByRole("heading", { name: "WNBA is between seasons" })).toBeVisible();
});

test("a search finds a team in any conference, and a short league has no search", async ({
  page,
}) => {
  await openLeague(page, "NCAAB");
  await view(page).getByRole("button", { name: "Standings" }).click();
  const search = page.getByTestId("standings-search");
  await expect(search).toBeVisible();
  await expect(page.getByTestId("standings-search-count")).toHaveCount(0);

  // Purdue is ranked and in the Big Ten: its line in the poll and its line
  // in its conference, neither of which is the table on screen.
  await search.fill("purd");
  await expect(page.getByTestId("standings-search-count")).toHaveText("2 teams");
  await expect(page.getByTestId("standings-group-select")).toHaveCount(0);
  await expect(page.getByTestId("standings-group").getByRole("heading")).toHaveText([
    "AP Top 25 (Week 6)",
    "Big Ten Conference",
  ]);
  const rows = page.getByTestId("standings-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Purdue Boilermakers");
  // Each table keeps its own columns side by side.
  const tables = page.getByTestId("standings-group");
  await expect(tables.first().getByRole("columnheader").last()).toHaveText("Last");
  await expect(tables.last().getByRole("columnheader", { name: "Pct" })).toBeVisible();
  await expect(tables.last().getByRole("columnheader", { name: "Last" })).toHaveCount(0);
  // The found team still opens its games.
  await rows.last().getByRole("button", { name: "Purdue Boilermakers" }).click();
  await expect(page.getByTestId("team-results")).toBeVisible();

  // A name in every conference lists each under its own table.
  await search.fill("second place");
  await expect(page.getByTestId("standings-search-count")).toHaveText("5 teams");
  await expect(page.getByTestId("standings-group")).toHaveCount(5);
  await expect(page.getByTestId("team-games")).toHaveCount(0);

  await search.fill("zzz");
  await expect(page.getByTestId("standings-search-count")).toHaveText(
    "No team in these standings matches that.",
  );
  await expect(rows).toHaveCount(0);

  // Cleared, the conference list is back where it was.
  await search.fill("");
  await expect(page.getByTestId("standings-group-select")).toBeVisible();
  await expect(page.getByTestId("standings-group").getByRole("heading")).toHaveText(
    "AP Top 25 (Week 6)",
  );

  // Four teams need no search.
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "NBA", exact: true })
    .click();
  await view(page).getByRole("button", { name: "Standings" }).click();
  await expect(page.getByTestId("standings-row").first()).toBeVisible();
  await expect(page.getByTestId("standings-search")).toHaveCount(0);
});

test("a league with divisions shows its tables by conference or by division", async ({ page }) => {
  await openLeague(page, "NBA");
  await view(page).getByRole("button", { name: "Standings" }).click();
  const tables = page.getByRole("group", { name: "Conference or division tables" });
  await expect(tables.getByRole("button", { name: "Conference" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const groups = page.getByTestId("standings-group");
  await expect(groups).toHaveCount(2);
  // Third in the conference, seven games behind its division's leader.
  const knicks = groups.first().getByTestId("standings-row").nth(2);
  await expect(knicks.getByRole("cell")).toHaveText(["3", "10", "15", ".400", "2", "L2"]);

  await page.getByTestId("standings-by-division").click();
  await expect(groups.getByRole("heading")).toHaveText([
    "Atlantic",
    "Central",
    "Northwest",
    "Pacific",
  ]);
  // Every division is on the page: no list to pick one from.
  await expect(page.getByTestId("standings-group-select")).toHaveCount(0);
  const atlantic = groups.first().getByTestId("standings-row");
  await expect(atlantic).toHaveCount(2);
  await expect(atlantic.nth(1)).toContainText("New York Knicks");
  await expect(atlantic.nth(1).getByRole("cell")).toHaveText(["2", "10", "15", ".400", "7", "L2"]);
  await expect(page.getByTestId("standings")).not.toContainText(
    /%|probab|odds|chance|forecast|pick/i,
  );
  // A team's games still open under its row.
  await atlantic.nth(1).getByRole("button", { name: "New York Knicks" }).click();
  await expect(page.getByTestId("team-games")).toBeVisible();
  await page.screenshot({ path: "test-results/standings-nba-divisions.png", fullPage: true });

  await page.getByTestId("standings-by-conference").click();
  await expect(groups).toHaveCount(2);
  await expect(page.getByTestId("team-games")).toHaveCount(0);
});

test("a league without divisions has no such switch", async ({ page }) => {
  await openLeague(page, "NHL");
  await view(page).getByRole("button", { name: "Standings" }).click();
  await expect(page.getByTestId("standings-group")).toHaveCount(2);
  await expect(page.getByTestId("standings-by-division")).toHaveCount(0);
});
