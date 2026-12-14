import { expect, test, type Page } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { scheduleSlate } from "../fixtures-schedule.ts";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";

/**
 * The schedule leagues' pages on a phone (360 px and 430 px): nothing runs
 * off the side, the controls are full touch targets, and the period list
 * and the facts panel fit the screen.
 */
async function overflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

async function openSport(page: Page, sport: string): Promise<void> {
  await mockMobileApi(page);
  await launchApp(page);
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "NFL", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Switch sport" })
    .locator(`[data-sport-chip='${sport}']`)
    .click();
}

test("a schedule page, its period list and a game's details fit a phone", async ({ page }) => {
  await openSport(page, "nba");
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // The period list opens inside the screen.
  const viewport = page.viewportSize();
  await page.getByRole("button", { name: /^Day: / }).click();
  const list = page.getByRole("menu");
  await expect(list).toBeVisible();
  const box = await list.boundingBox();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(viewport?.width ?? 0);
  await page.keyboard.press("Escape");

  // Away from today, the way back is a touch target and the row still fits.
  await page.getByRole("button", { name: "Next day" }).click();
  const home = page.getByTestId("period-home");
  expect((await home.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `test-results/phone-period-home-${String(viewport?.width)}.png` });
  await home.click();
  await expect(page.getByTestId("period-home")).toHaveCount(0);

  // Details: a full touch target, and the panel fits.
  const card = page.getByTestId("schedule-game").first();
  const details = card.getByTestId("game-details");
  expect((await details.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await details.click();
  await expect(card.getByTestId("game-facts")).toContainText("recent results");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `test-results/phone-schedule-${String(viewport?.width)}.png` });
});

test("college basketball's men's and women's switch is a touch target on a phone", async ({
  page,
}) => {
  await openSport(page, "ncaab");
  const pick = page.getByRole("group", { name: "Men's or women's basketball" });
  for (const button of await pick.getByRole("button").all()) {
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }
  // The ranked-teams button is a touch target and its list fits.
  const ranked = page.getByTestId("ranked-filter");
  expect((await ranked.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await ranked.click();
  await expect(page.getByTestId("schedule-game")).toHaveCount(2);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await ranked.click();
  await pick.getByRole("button", { name: "Women" }).click();
  await expect(page.getByTestId("schedule-game").first()).toContainText("UConn Huskies");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("the conference list on a long college day is a touch target and fits a phone", async ({
  page,
}) => {
  await openSport(page, "ncaab");
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(14);
  const conference = page.getByTestId("conference-filter");
  const box = await conference.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  // The longest name still leaves the list inside the screen.
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await conference.selectOption("Atlantic 10 Conference");
  await expect(games).toHaveCount(1);
  await expect(page.getByTestId("team-filter-count")).toHaveText("1 of 14 games");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await conference.selectOption("");
  await expect(games).toHaveCount(14);
});

test("a game row with a listing and a neutral site mark fits a phone", async ({ page }) => {
  await openSport(page, "ncaaf");
  const first = page.getByTestId("schedule-game").first();
  await expect(first.getByTestId("game-broadcast")).toBeVisible();
  await expect(first.getByTestId("game-live-detail")).toHaveText("End of 2nd");
  const mark = first.getByTestId("game-neutral");
  await expect(mark).toHaveText("Neutral site");
  const box = await mark.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("the soccer list, a league between seasons and the way back fit a phone", async ({ page }) => {
  await openSport(page, "soccer");
  const leagues = page.getByRole("list", { name: "Soccer leagues" });
  await expect(leagues.getByRole("button").first()).toBeVisible();
  for (const row of await leagues.getByRole("button").all()) {
    expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await leagues.getByRole("button", { name: /MLS/ }).click();
  await expect(page.getByTestId("opening-line")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const back = page.getByRole("button", { name: "Soccer leagues" });
  expect((await back.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await back.click();
  await expect(leagues).toBeVisible();

  await leagues.getByRole("button", { name: /Champions League/ }).click();
  await expect(page.getByTestId("season-break")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  for (const control of await page.getByRole("button", { name: /(Previous|Next) round/ }).all()) {
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }
});

test("a finished game's ending fits on a phone", async ({ page }) => {
  await openSport(page, "nhl");
  await page.getByRole("button", { name: "Previous day" }).click();
  const label = page.getByTestId("schedule-game").first().getByText("Final, shootout");
  await expect(label).toBeVisible();
  const box = await label.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true);
});

test("the busiest game row header stays on one line inside a phone", async ({ page }) => {
  await mockMobileApi(page);
  // The longest live status in plain words, three networks and the
  // neutral-site mark on one game.
  await page.route("**/api/sports/slate**", (route) => {
    const league = new URL(route.request().url()).searchParams.get("league") ?? "";
    const slate = scheduleSlate(league) as {
      leagues: Record<string, { events: Record<string, unknown>[] }>;
    };
    const first = slate.leagues[league].events.at(0);
    if (first) {
      first["liveDetail"] = "Bot 9th";
      first["broadcast"] = "ESPN, ABC, NBA TV";
      first["neutralSite"] = true;
    }
    return route.fulfill({ json: slate });
  });
  await launchApp(page);
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "NFL", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Switch sport" })
    .locator("[data-sport-chip='nba']")
    .click();
  const first = page.getByTestId("schedule-game").first();
  const status = first.getByTestId("game-live-detail");
  await expect(status).toHaveText("Bottom of the 9th");
  const width = page.viewportSize()?.width ?? 0;
  const statusBox = await status.boundingBox();
  const markBox = await first.getByTestId("game-neutral").boundingBox();
  const showBox = await first.getByTestId("game-broadcast").boundingBox();
  for (const box of [statusBox, markBox, showBox]) {
    expect(box).not.toBeNull();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width).toBe(true);
  }
  // One line: the status does not wrap, and every part shares its row.
  expect(Math.abs((statusBox?.y ?? 0) - (markBox?.y ?? 99))).toBeLessThanOrEqual(2);
  expect(Math.abs((statusBox?.y ?? 0) - (showBox?.y ?? 99))).toBeLessThanOrEqual(2);
  expect(statusBox?.height ?? 99).toBeLessThanOrEqual((markBox?.height ?? 0) + 1);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a finished game's winner and dimmed loser fit a phone", async ({ page }) => {
  await openSport(page, "nhl");
  await page.getByRole("button", { name: "Previous day" }).click();
  const game = page.getByTestId("schedule-game").first();
  const won = game.locator("[data-outcome='won']");
  const lost = game.locator("[data-outcome='lost']");
  await expect(won).toHaveCount(1);
  await expect(lost).toHaveCount(1);
  // The loser's logo is dimmed; the winner's is not.
  const opacity = (side: typeof won) =>
    side.getByTestId("team-mark").evaluate((el) => getComputedStyle(el).opacity);
  expect(await opacity(lost)).toBe("0.5");
  expect(await opacity(won)).toBe("1");
  const width = page.viewportSize()?.width ?? 0;
  for (const side of [won, lost]) {
    const box = await side.boundingBox();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width).toBe(true);
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a tie settled on penalties fits a phone with its shootout scores", async ({ page }) => {
  await openSport(page, "soccer");
  await page
    .getByRole("list", { name: "Soccer leagues" })
    .getByRole("button", { name: /Premier League/ })
    .click();
  // Soccer pages by matchday: yesterday's settled tie is on this one.
  const game = page.getByTestId("schedule-game").filter({ has: page.getByTestId("game-shootout") });
  await expect(game).toHaveCount(1);
  await expect(game.getByTestId("game-shootout")).toHaveCount(2);
  await expect(game.locator("[data-outcome='won']")).toContainText("(4)");
  const width = page.viewportSize()?.width ?? 0;
  for (const score of await game.getByTestId("game-shootout").all()) {
    const box = await score.boundingBox();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width).toBe(true);
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
