import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";

/**
 * D-183 — a schedule league's game that has open markets is traded the way
 * an NFL game is: the price on the row, a tap into the same ticket, the
 * same review numbers, Confirm, "Trade executed". A soccer game has a
 * third side, the Draw. A game with no market keeps its "Market pending"
 * state and offers nothing to tap (schedule.spec.ts covers a league with
 * none at all).
 */
const leagues = (page: Page) => page.getByRole("navigation", { name: "Leagues" });

test("NBA: a price on the row, three taps to an executed trade", async ({ page }) => {
  const { state } = await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  await launchApp(page);
  await signIn(page);
  await leagues(page).getByRole("button", { name: "NBA", exact: true }).click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
  await expect(page.getByTestId("league-market-line")).toHaveText(
    "Games showing a price have an open market. The others are schedule only.",
  );

  // Both games of the day carry the market's own price, on both sides.
  const games = page.getByTestId("schedule-game");
  await expect(games).toHaveCount(2);
  await expect(games.first().locator("[data-source='market']")).toBeVisible();
  await expect(games.first().locator("[data-price-side]")).toHaveCount(2);
  await expect(games.first().locator("[data-price-side='0']")).toContainText("62¢");
  await expect(games.first().locator("[data-price-side='1']")).toContainText("38¢");
  await expect(page.getByTestId("market-pending")).toHaveCount(0);
  // No draw in basketball, and no paper or combo control that leads nowhere.
  await expect(page.getByTestId("draw-row")).toHaveCount(0);
  await expect(page.locator("[data-combo-side]")).toHaveCount(0);

  // Tap 1 — the price of the game still to be played.
  await games.nth(1).locator("[data-price-side='0']").click();
  const ticket = page.getByTestId("trade-ticket");
  await expect(ticket).toBeVisible();
  await expect(ticket.locator("[data-side]")).toHaveCount(2);
  await expect(ticket.locator("[data-side='0']")).toHaveAttribute("aria-pressed", "true");
  await expect(ticket.getByText("Paper trade")).toHaveCount(0);
  await expect(page.getByTestId("balance-line")).toContainText("$250.00");

  // Tap 2 — the amount; the review block is the NFL ticket's.
  await ticket.locator("[data-preset='100']").click();
  await expect(page.getByTestId("fee-lines").locator("dd")).toHaveText([
    "$99.65",
    "$0.35",
    "0.35%",
    "$100.00",
  ]);

  // Tap 3 — Confirm.
  await page.getByTestId("confirm").click();
  await expect(page.getByTestId("trade-executed")).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => state.fills).toBeGreaterThan(0);
  // The trade was built for this game's home market.
  expect(state.built.at(-1)).toEqual({
    providerEventId: "nba-2",
    outcomeIndex: 0,
    direction: "buy",
  });
  await page.screenshot({ path: "test-results/parity-nba.png" });
});

test("Premier League: the Draw is a third side, on the row and in the ticket", async ({ page }) => {
  const { state } = await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  await launchApp(page);
  await signIn(page);
  await leagues(page).getByRole("button", { name: "Soccer", exact: true }).click();
  await page
    .getByRole("list", { name: "Soccer leagues" })
    .getByRole("button", { name: /Premier League/ })
    .click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();

  const game = page.getByTestId("schedule-game").filter({ hasText: "Liverpool" }).first();
  // Each side has its own price: they are three markets, not one number.
  await expect(game.locator("[data-price-side='0']")).toContainText("47¢");
  await expect(game.locator("[data-price-side='1']")).toContainText("25¢");
  await expect(game.getByTestId("draw-row")).toContainText("Draw 29¢");

  await game.getByRole("button", { name: "Trade the draw" }).click();
  const ticket = page.getByTestId("trade-ticket");
  await expect(ticket.locator("[data-side]")).toHaveCount(3);
  await expect(ticket.locator("[data-side='2']")).toHaveAttribute("aria-pressed", "true");
  await expect(ticket.locator("[data-side='2']")).toHaveText("Draw 29¢");
  await expect(ticket).toContainText("a level game pays the Draw");
  // The NFL's tie wording is not shown where a tie is an outcome.
  await expect(ticket).not.toContainText("tied games settle both sides");

  await ticket.locator("[data-preset='25']").click();
  await page.getByTestId("confirm").click();
  const executed = page.getByTestId("trade-executed");
  await expect(executed).toBeVisible({ timeout: 20_000 });
  await expect(executed).toContainText("Draw contracts");
  await expect(executed).toContainText("if the game ends in a draw");
  await expect(ticket).toContainText("Liverpool v Everton");
  expect(state.built.at(-1)).toEqual({
    providerEventId: "epl-2",
    outcomeIndex: 2,
    direction: "buy",
  });
  await page.screenshot({ path: "test-results/parity-epl.png" });
});

test("a finished game shows no price, and last season's results cannot be tapped", async ({
  page,
}) => {
  await mockApi(page, { scheduleMarkets: true });
  await launchApp(page);
  await leagues(page).getByRole("button", { name: "NHL", exact: true }).click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
  await page.getByRole("button", { name: "Previous day" }).click();
  const finals = page.getByTestId("schedule-game");
  await expect(finals.first()).toContainText("Final");
  await expect(page.locator("[data-price-side]")).toHaveCount(0);
});
