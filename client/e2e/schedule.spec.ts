import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * The leagues that have a schedule and no market (multi-sport scheduling,
 * P0b): each page shows real games by day, week or round, or says when
 * the league is back. Nothing on them can be traded.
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

test("a league in season shows its games by day, with no price to tap", async ({ page }) => {
  await openLeague(page, "NBA");
  await expect(page.getByTestId("season-status")).toHaveText("In season");
  await expect(
    page.getByText("Schedule only. Markets are not open for this league yet."),
  ).toBeVisible();

  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(2);
  await expect(games.first()).toContainText("Live");
  await expect(games.first()).toContainText("Boston Celtics");
  await expect(games.first()).toContainText("54");
  await expect(page.getByTestId("market-pending")).toHaveCount(2);
  // No price, no combo, no ticket: the league has no market.
  await expect(page.locator("[data-price-side]")).toHaveCount(0);
  await expect(page.locator("[data-combo-side]")).toHaveCount(0);
  await expect(page.getByText("Pick a price on any upcoming game")).toHaveCount(0);

  const today = await page.getByTestId("period-current").innerText();
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(page.getByTestId("period-current")).not.toHaveText(today);
  await expect(games).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Next day" })).toBeDisabled();
  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(page.getByTestId("period-current")).toHaveText(today);
  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(page.getByTestId("schedule-empty")).toBeVisible();

  await page.screenshot({ path: "test-results/schedule-nba.png" });
});

test("a league between seasons says when it is back, and whether that date is confirmed", async ({
  page,
}) => {
  await openLeague(page, "MLB");
  await expect(page.getByTestId("season-status")).toHaveText("Offseason");
  await expect(page.getByRole("heading", { name: "MLB is between seasons" })).toBeVisible();
  await expect(page.getByTestId("opening-line")).toContainText("2027 season.");
  await expect(page.getByTestId("opening-line")).toContainText("Expected to open");
  await expect(page.getByTestId("opening-line")).toContainText("Date not confirmed.");
  await expect(page.getByTestId("schedule-game")).toHaveCount(0);
  await page.screenshot({ path: "test-results/schedule-mlb.png" });

  // No date in the feed: the page says so and makes none up.
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "WNBA", exact: true })
    .click();
  await expect(page.getByTestId("opening-line")).toHaveText("Opening date not announced yet.");
});

test("college football steps by week and opens on the current one", async ({ page }) => {
  await openLeague(page, "NCAAF");
  await expect(page.getByTestId("season-status")).toHaveText("Postseason");
  await expect(page.getByTestId("period-current")).toHaveText("Bowls");
  await expect(page.getByTestId("schedule-game")).toHaveCount(3);
  await page.getByRole("button", { name: "Previous week" }).click();
  await expect(page.getByTestId("period-current")).toHaveText("Week 16");
});

test("college basketball asks men's or women's, each with its own games", async ({ page }) => {
  await openLeague(page, "NCAAB");
  const pick = page.getByRole("group", { name: "Men's or women's basketball" });
  await expect(pick.getByRole("button", { name: "Men", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("schedule-game").first()).toContainText("Duke Blue Devils");
  await pick.getByRole("button", { name: "Women" }).click();
  await expect(page.getByTestId("schedule-game").first()).toContainText("UConn Huskies");
  await expect(page.getByText("Duke Blue Devils")).toHaveCount(0);
});

test("soccer lists the home side first; the other sports list the visitors first", async ({
  page,
}) => {
  await openLeague(page, "NBA");
  // Boston is at home: the visitors come first.
  await expect(page.getByTestId("schedule-game").first()).toHaveText(
    /New York Knicks.*Boston Celtics/s,
  );
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "Soccer", exact: true })
    .click();
  await page
    .getByRole("list", { name: "Soccer leagues" })
    .getByRole("button", { name: /Premier League/ })
    .click();
  // Arsenal is at home: the home side comes first.
  await expect(page.getByTestId("schedule-game").first()).toHaveText(/Arsenal.*AFC Bournemouth/s);
});

test("a cup on a break opens where play resumes and says when", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "Soccer", exact: true })
    .click();
  const leagues = page.getByRole("list", { name: "Soccer leagues" });
  await expect(leagues.getByRole("button", { name: /Champions League/ })).toContainText(
    "Season break",
  );
  await leagues.getByRole("button", { name: /Champions League/ }).click();
  await expect(page.getByTestId("season-break")).toContainText("Play resumes");
  await expect(page.getByTestId("period-current")).toHaveText("Knockout Round Playoffs");
  await page.getByRole("button", { name: "Previous round" }).click();
  await expect(page.getByTestId("period-current")).toHaveText("League Phase");
  await expect(page.getByTestId("schedule-game").first()).toContainText("Real Madrid");

  // MLS: between seasons with a confirmed date.
  await page.getByRole("button", { name: "Soccer leagues" }).click();
  await leagues.getByRole("button", { name: /MLS/ }).click();
  await expect(page.getByTestId("opening-line")).toContainText("Opens ");
  await expect(page.getByTestId("opening-line")).not.toContainText("not confirmed");
});

test("a card opens what is known about the game, and predicts nothing", async ({ page }) => {
  await openLeague(page, "NBA");
  const card = page.getByTestId("schedule-game").first();
  await card.getByTestId("game-details").click();
  const facts = card.getByTestId("game-facts");
  await expect(facts).toContainText("TD Garden");
  await expect(facts).toContainText("New York Knicks: recent results");
  // One of the two went to overtime: the form and the result say so.
  await expect(facts).toContainText("1 win, 1 loss (1 past regular time)");
  await expect(facts).toContainText("L 95-101 (overtime) at MIA");
  await expect(facts).toContainText("No recent results stored yet.");
  await expect(facts).toContainText("This is not a season record.");
  await expect(facts).not.toContainText(/%|probab|odds|chance|forecast|pick/i);
  await page.screenshot({ path: "test-results/schedule-facts.png" });
  await card.getByTestId("game-details").click();
  await expect(facts).toHaveCount(0);
});

test("a game whose start moved says so, and the others do not", async ({ page }) => {
  await openLeague(page, "NBA");
  // Today's games carry no note.
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  await expect(page.getByTestId("schedule-change")).toHaveCount(0);
  await page.getByRole("button", { name: "Next day" }).click();
  const moved = page.getByTestId("schedule-change");
  await expect(moved).toHaveCount(1);
  await expect(moved).toContainText(/^Time changed\. Was .+\.$/);
  await page.screenshot({ path: "test-results/schedule-change.png" });
});

test("a long day of games can be searched by team, and a short one has no search box", async ({
  page,
}) => {
  await openLeague(page, "NBA");
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  await expect(page.getByTestId("team-filter")).toHaveCount(0);

  await openLeague(page, "NCAAB");
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(14);
  const box = page.getByTestId("team-filter");
  await box.fill("kans");
  await expect(games).toHaveCount(1);
  await expect(games.first()).toContainText("Kansas Jayhawks");
  await expect(page.getByTestId("team-filter-count")).toHaveText("1 of 14 games");
  await box.fill("zzz");
  await expect(games).toHaveCount(0);
  await expect(page.getByTestId("team-filter-count")).toHaveText(
    "No team in these games matches that.",
  );
  await expect(box).toBeVisible();
  await box.fill("");
  await expect(games).toHaveCount(14);
});

test("a side with stored season results shows its count and the date it counts from", async ({
  page,
}) => {
  await openLeague(page, "NBA");
  const card = page.getByTestId("schedule-game").nth(1);
  await card.getByTestId("game-details").click();
  const facts = card.getByTestId("game-facts");
  await expect(facts.getByTestId("team-record")).toHaveText(/^Since Oct 22: 14 wins, 9 losses$/);
  await expect(facts).toContainText(
    "Counts cover stored games only and may not be the full season.",
  );
  await expect(facts).not.toContainText("season record");
  await expect(facts).not.toContainText(/%|probab|odds|chance|forecast|pick/i);
  await page.screenshot({ path: "test-results/schedule-record.png" });
});

test("a game with no time announced says so instead of a clock time", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "NHL", exact: true })
    .click();
  const games = page.getByTestId("schedule-game");
  await expect(games.first()).toBeVisible();
  const tbd = games.filter({ has: page.getByTestId("time-tbd") });
  await expect(tbd).toHaveCount(1);
  await expect(tbd).toContainText("Time to be announced");
  await expect(tbd).toContainText("Dallas Stars");
  await expect(tbd).not.toContainText(/\d{1,2}:\d{2}/);
});

test("a ranked college side shows its ranking beside its name, and no other side does", async ({
  page,
}) => {
  await openLeague(page, "NCAAF");
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(3);
  await expect(page.getByTestId("team-rank")).toHaveCount(1);
  await expect(games.first().getByTestId("team-rank")).toHaveText("Ranked 4");
  await expect(games.first()).not.toContainText(/%|probab|odds|chance|forecast|pick/i);
  await page.screenshot({ path: "test-results/schedule-ncaaf-rank.png" });
  // A league with no rankings shows none.
  await openLeague(page, "NBA");
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  await expect(page.getByTestId("team-rank")).toHaveCount(0);
});

test("away from the step the page opens on, a button leads back to it", async ({ page }) => {
  await openLeague(page, "NBA");
  const current = page.getByTestId("period-current");
  const opening = await current.textContent();
  await expect(page.getByTestId("period-home")).toHaveCount(0);
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(current).not.toHaveText(opening ?? "");
  const home = page.getByTestId("period-home");
  await expect(home).toHaveText("Today");
  await home.click();
  await expect(current).toHaveText(opening ?? "");
  await expect(page.getByTestId("period-home")).toHaveCount(0);

  // A cup on a break opens where play resumes, so the way back says so.
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "Soccer", exact: true })
    .click();
  await page
    .getByRole("list", { name: "Soccer leagues" })
    .getByRole("button", { name: /Champions League/ })
    .click();
  await expect(page.getByTestId("period-current")).toHaveText("Knockout Round Playoffs");
  await page.getByRole("button", { name: "Previous round" }).click();
  await expect(page.getByTestId("period-home")).toHaveText("Next games");
});

test("a long college day can be cut to the games with a ranked side", async ({ page }) => {
  await openLeague(page, "NCAAB");
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(14);
  const ranked = page.getByTestId("ranked-filter");
  await expect(ranked).toHaveAttribute("aria-pressed", "false");
  await ranked.click();
  await expect(ranked).toHaveAttribute("aria-pressed", "true");
  await expect(games).toHaveCount(2);
  await expect(page.getByTestId("team-filter-count")).toHaveText("2 of 14 games");
  await expect(games.first().getByTestId("team-rank")).toHaveText("Ranked 7");
  // The search works inside the ranked games.
  await page.getByTestId("team-filter").fill("tech institute 9");
  await expect(games).toHaveCount(1);
  await expect(games.first().getByTestId("team-rank")).toHaveText("Ranked 21");
  await page.getByTestId("team-filter").fill("");
  await ranked.click();
  await expect(games).toHaveCount(14);
  await expect(page.getByTestId("team-filter-count")).toHaveCount(0);

  // A league with no rankings has no such button.
  await openLeague(page, "NBA");
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  await expect(page.getByTestId("ranked-filter")).toHaveCount(0);
});

test("a long college day can be cut to one conference's games", async ({ page }) => {
  await openLeague(page, "NCAAB");
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(14);
  const conference = page.getByTestId("conference-filter");
  // Only the conferences with a game that day, in the standings' order.
  await expect(conference.getByRole("option")).toHaveText([
    "All conferences",
    "Atlantic 10 Conference",
    "Big East Conference",
    "Big 12 Conference",
  ]);
  await conference.selectOption("Big East Conference");
  await expect(games).toHaveCount(1);
  await expect(games.first()).toContainText("State College 4 Owls");
  await expect(page.getByTestId("team-filter-count")).toHaveText("1 of 14 games");
  // It works with the ranked filter: the Big 12's one game has a ranked side.
  await conference.selectOption("Big 12 Conference");
  await page.getByTestId("ranked-filter").click();
  await expect(games).toHaveCount(1);
  await expect(games.first().getByTestId("team-rank")).toHaveText("Ranked 21");
  await page.getByTestId("ranked-filter").click();
  await conference.selectOption("");
  await expect(games).toHaveCount(14);
  await expect(page.getByTestId("team-filter-count")).toHaveCount(0);

  // A league without conferences to pick from has no such list.
  await openLeague(page, "NBA");
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  await expect(page.getByTestId("conference-filter")).toHaveCount(0);
});

test("a game that belongs to an event shows its name, and an ordinary game shows none", async ({
  page,
}) => {
  await openLeague(page, "NCAAF");
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(3);
  await expect(page.getByTestId("game-note")).toHaveCount(1);
  await expect(games.first().getByTestId("game-note")).toHaveText("Rose Bowl Game");
  await page.screenshot({ path: "test-results/schedule-ncaaf-note.png" });
});

test("a game shown on national television names the networks, and others name none", async ({
  page,
}) => {
  await openLeague(page, "NCAAF");
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(3);
  await expect(page.getByTestId("game-broadcast")).toHaveCount(1);
  await expect(games.first().getByTestId("game-broadcast")).toHaveText("Shown on ABC, ESPN");
});

test("a game at a neutral site says so, and the others do not", async ({ page }) => {
  await openLeague(page, "NCAAF");
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(3);
  await expect(page.getByTestId("game-neutral")).toHaveCount(1);
  await expect(games.first().getByTestId("game-neutral")).toHaveText("Neutral site");
});

test("a game being played says where it stands, and the others do not", async ({ page }) => {
  await openLeague(page, "NHL");
  const games = page.getByTestId("schedule-game");
  await expect(games.first()).toContainText("Live");
  await expect(games.first().getByTestId("game-live-detail")).toHaveText("End of 2nd");
  await expect(page.getByTestId("game-live-detail")).toHaveCount(1);
});

test("a finished game says when it went past regular time", async ({ page }) => {
  await openLeague(page, "NHL");
  await page.getByRole("button", { name: "Previous day" }).click();
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(2);
  await expect(games.nth(0)).toContainText("Final, shootout");
  await expect(games.nth(1)).toContainText("Final");
  await expect(games.nth(1)).not.toContainText("Final,");
});

test("a finished game marks its winner and dims the losing side; a live game marks neither", async ({
  page,
}) => {
  await openLeague(page, "NHL");
  const today = page.getByTestId("schedule-game");
  await expect(today.first()).toContainText("Live");
  await expect(page.locator("[data-outcome]")).toHaveCount(0);
  await page.getByRole("button", { name: "Previous day" }).click();
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(2);
  // 3-2 to the home side (listed second), 1-4 to the away side (listed first).
  await expect(games.nth(0).locator("[data-outcome='won']")).toHaveCount(1);
  await expect(games.nth(0).locator("[data-outcome='lost']")).toHaveCount(1);
  await expect(games.nth(0).locator("[data-outcome='won']")).toContainText("3");
  await expect(games.nth(1).locator("[data-outcome='won']")).toContainText("4");
  await expect(games.nth(1).locator("[data-outcome='lost']")).toContainText("1");
  await expect(games.nth(1).locator("[data-outcome='lost'] [data-testid='team-mark']")).toHaveClass(
    /opacity-50/,
  );
});

test("a tie settled on penalties shows the shootout and marks its winner", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "Soccer", exact: true })
    .click();
  await page
    .getByRole("list", { name: "Soccer leagues" })
    .getByRole("button", { name: /Premier League/ })
    .click();
  // Soccer pages by matchday: yesterday's settled tie is on this one.
  const game = page.getByTestId("schedule-game").filter({ has: page.getByTestId("game-shootout") });
  await expect(game).toHaveCount(1);
  await expect(game).toContainText("Final, penalties");
  await expect(game.getByTestId("game-shootout")).toHaveCount(2);
  // 2-2, then 3-4 on penalties to the away side (listed second in soccer).
  await expect(game.locator("[data-outcome='lost']")).toContainText("2, penalties (3)");
  await expect(game.locator("[data-outcome='won']")).toContainText("2, penalties (4)");
});

test("a failed refresh retains scores as delayed until the feed recovers", async ({ page }) => {
  await page.clock.install();
  await openLeague(page, "NBA");
  const schedule = page.getByTestId("schedule-page");
  const game = schedule.getByTestId("schedule-game").first();
  await expect(game).toContainText("Live");
  await page.route(
    "**/api/sports/slate?league=nba**",
    (route) => route.fulfill({ json: { leagues: { nba: { error: "unavailable" } } } }),
    { times: 1 },
  );
  await page.clock.fastForward(61000);
  await expect(game).toContainText("Delayed");
  await expect(game).not.toContainText("Live");
  await expect(schedule.getByTestId("freshness")).toContainText("Data as of");
  await page.clock.fastForward(61000);
  await expect(game).toContainText("Live");
  await expect(schedule.getByText("Scores may be behind the game.")).toHaveCount(0);
});
