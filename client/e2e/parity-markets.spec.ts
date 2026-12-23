import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi, openAsk, signIn } from "./harness.ts";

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
  // No draw in basketball. Each side of a game with a market can go in a combo.
  await expect(page.getByTestId("draw-row")).toHaveCount(0);
  await expect(games.first().locator("[data-combo-side]")).toHaveCount(2);
  await expect(page.getByTestId("combo-entry")).toBeVisible();

  // Tap 1 — the price of the game still to be played.
  await games.nth(1).locator("[data-price-side='0']").click();
  const ticket = page.getByTestId("trade-ticket");
  await expect(ticket).toBeVisible();
  await expect(ticket.locator("[data-side]")).toHaveCount(2);
  await expect(ticket.locator("[data-side='0']")).toHaveAttribute("aria-pressed", "true");
  // Real or paper, as on the NFL ticket.
  await expect(ticket.getByTestId("ticket-mode-paper")).toBeVisible();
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

/** Discover, the way a person reaches it: a phrase in the dock. */
async function openDiscover(page: Page) {
  const dock = await openAsk(page);
  await dock.fill("What can I trade this week?");
  await dock.press("Enter");
  await expect(page.getByRole("heading", { name: "Markets" })).toBeVisible();
}

async function openPremierLeague(page: Page) {
  await leagues(page).getByRole("button", { name: "Soccer", exact: true }).click();
  await page
    .getByRole("list", { name: "Soccer leagues" })
    .getByRole("button", { name: /Premier League/ })
    .click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
}

test("Premier League: a game's market page is the NFL's, with the Draw as a third side", async ({
  page,
}) => {
  await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  await launchApp(page);
  await signIn(page);
  await openPremierLeague(page);

  const game = page.getByTestId("schedule-game").filter({ hasText: "Liverpool" }).first();
  await game.getByTestId("open-market").click();
  const market = page.getByTestId("schedule-market-page");
  await expect(market.getByRole("heading", { name: "Liverpool v Everton" })).toBeVisible();

  // The summary: three sides, each at its own market's price.
  const summary = market.getByTestId("market-summary");
  await expect(summary.locator("[data-summary-side]")).toHaveCount(3);
  await expect(summary.locator("[data-summary-side='0']")).toContainText("47¢");
  await expect(summary.locator("[data-summary-side='2']")).toContainText("Draw");
  await expect(summary.locator("[data-summary-side='2']")).toContainText("29¢");
  await expect(summary.locator("[data-summary-side='1']")).toContainText("25¢");
  // The chart draws a Draw line.
  await expect(market.getByTestId("legend-draw")).toContainText("29%");
  await expect(market.locator("[data-series='draw']")).toHaveCount(1);

  // The same deeper sections as the NFL page (D-183). Research reads the
  // side's market price, the sportsbook line and the stored facts, and
  // says no Mantua model covers the league: there is no model probability.
  await market.getByTestId("toggle-depth").click();
  await expect(market.getByTestId("market-depth")).toBeVisible();
  await market.getByTestId("toggle-research").click();
  const research = market.getByTestId("market-research");
  await expect(research.locator("[data-testid^='research-side-']")).toHaveCount(3);
  await expect(research.getByTestId("research-price")).toHaveText("47¢");
  await expect(research.getByTestId("research-book")).toHaveText(
    "Sportsbook line 47% at DraftKings",
  );
  await expect(research.getByTestId("research-facts")).toContainText("at home, at Anfield");
  // Weather outside the NFL (D-183): US games only, so this one says so.
  await expect(research.getByTestId("research-weather")).toHaveText(
    "Weather: Played in Liverpool, England: Mantua's forecast source covers games in the United States only.",
  );
  await expect(research.getByTestId("research-note")).toContainText(
    "No Mantua model covers the Premier League",
  );
  await expect(research.getByTestId("research-probability")).toHaveCount(0);
  await research.getByTestId("research-side-2").click();
  await expect(research.getByTestId("research-price")).toHaveText("29¢");
  await expect(research.getByTestId("research-facts")).toContainText("1 of the 1 ended level.");
  // The venue comparison is offered here too (D-183, compare-parity.spec.ts).
  await expect(market.getByTestId("market-compare")).toBeVisible();
  await market.getByTestId("market-more").click();
  await expect(market.getByRole("tab", { name: "Your positions" })).toBeVisible();
  await expect(market.getByRole("tab", { name: "Top holders" })).toBeVisible();
  await expect(market.getByRole("tab", { name: "Agent" })).toBeVisible();

  // The ticket stays beside the page, on this game.
  await expect(page.getByTestId("trade-ticket")).toContainText("Liverpool v Everton");
  await page.screenshot({ path: "test-results/parity-epl-market.png" });

  await market.getByRole("button", { name: "Back to games" }).click();
  await expect(page.getByTestId("schedule-market-page")).toHaveCount(0);
  await expect(game).toBeVisible();
});

test("a held Draw position is named as a draw and closes on the Draw side", async ({ page }) => {
  await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  const startsAt = Math.floor(Date.now() / 1000) + 3600;
  await page.route("**/api/markets/positions**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        positions: [
          {
            marketId: "0x" + "ab".repeat(32),
            outcomeIndex: 2,
            label: "Draw, Liverpool v Everton",
            state: "OPEN",
            startsAt,
            side: "yes",
            balance: "40000000",
            impliedProbBps: 2900,
            valueRaw: "11600000",
            league: "epl",
            providerEventId: "epl-2",
            entryPriceBps: 2500,
            pnlRaw: "1600000",
            potentialPayoutRaw: "40000000",
          },
        ],
      }),
    }),
  );
  await launchApp(page);
  await signIn(page);
  await openPremierLeague(page);
  const game = page.getByTestId("schedule-game").filter({ hasText: "Liverpool" }).first();
  await game.getByTestId("open-market").click();
  const market = page.getByTestId("schedule-market-page");
  await market.getByTestId("market-more").click();
  await expect(market).toContainText("Draw, Liverpool v Everton");
  await expect(market).toContainText("40.00 contracts");

  // Close: the league's page again, the ticket on Sell, on the Draw, with
  // everything held filled in.
  await market.getByTestId("close-position").click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
  const ticket = page.getByTestId("trade-ticket");
  await expect(ticket.locator("[data-side='2']")).toHaveAttribute("aria-pressed", "true");
  await expect(ticket.getByLabel("Contracts to sell")).toHaveValue("40");
  await ticket.locator("[data-side='0']").click();
  await expect(ticket.getByLabel("Amount in dollars")).toBeVisible();
  await expect(ticket.getByLabel("Amount in dollars")).not.toHaveValue("40");
});

test("NFL: closing an away position opens the ticket on the away side", async ({ page }) => {
  await mockApi(page, { termsAccepted: true });
  await page.route("**/api/markets/positions**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        positions: [
          {
            marketId: "0x" + "cd".repeat(32),
            outcomeIndex: 1,
            label: "Kansas City Chiefs to beat Las Vegas Raiders",
            state: "OPEN",
            startsAt: Math.floor(Date.now() / 1000) + 3600,
            side: "yes",
            balance: "12000000",
            impliedProbBps: 5000,
            valueRaw: "6000000",
            league: "nfl",
            providerEventId: "401547401",
            entryPriceBps: 5000,
            pnlRaw: "0",
          },
        ],
      }),
    }),
  );
  await launchApp(page);
  await signIn(page);
  await page.getByRole("button", { name: "NFL", exact: true }).first().click();
  await page.getByTestId("game-row").first().click();
  await page.getByTestId("market-more").click();
  await expect(page.getByText("Kansas City Chiefs to beat Las Vegas Raiders")).toBeVisible();
  await page.getByTestId("close-position").click();
  // The Chiefs are the visitors: side 1, not the home side the page defaults to.
  const ticket = page.getByTestId("trade-ticket");
  await expect(ticket.locator("[data-side='1']")).toHaveAttribute("aria-pressed", "true");
  await expect(ticket.getByLabel("Contracts to sell")).toHaveValue("12");
  await ticket.locator("[data-side='0']").click();
  await expect(ticket.getByLabel("Amount in dollars")).toBeVisible();
  await expect(ticket.getByLabel("Amount in dollars")).not.toHaveValue("12");
});

test("Premier League: a paper trade on the Draw is priced and recorded as a draw", async ({
  page,
}) => {
  await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  const quote = (amount: number) => ({
    providerEventId: "epl-2",
    outcomeIndex: 2,
    outcomeLabel: "Draw",
    matchup: "Liverpool v Everton",
    direction: "buy",
    amount,
    tradable: { ok: true },
    referencePriceBps: 2900,
    referenceSource: "pool",
    fill: { usdc: amount, contracts: amount / 0.3, feeUsdc: 0.09, fillPriceBps: 3000 },
    fillSource: "pool",
    priceImpactBps: 100,
    depthUsdc: 500,
    payoutIfWinUsdc: Math.round((amount / 0.3) * 100) / 100,
    note: null,
    quotedAt: new Date().toISOString(),
    marketSource: "mantua",
  });
  const asked: { outcomeIndex: number; providerEventId: string }[] = [];
  await page.route("**/api/paper/quote", (route) => {
    const body = route.request().postDataJSON() as {
      outcomeIndex: number;
      providerEventId: string;
      amount: number;
    };
    asked.push({ outcomeIndex: body.outcomeIndex, providerEventId: body.providerEventId });
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        quote: quote(body.amount),
        position: null,
        cashUsdc: 250,
        startingUsdc: 250,
      }),
    });
  });
  const placed: { outcomeIndex: number }[] = [];
  await page.route("**/api/paper/trade", (route) => {
    const body = route.request().postDataJSON() as { outcomeIndex: number; amount: number };
    placed.push({ outcomeIndex: body.outcomeIndex });
    const q = quote(body.amount);
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        quote: q,
        fill: {
          id: "f1",
          direction: "buy",
          usdc: q.fill.usdc,
          contracts: q.fill.contracts,
          fillPriceBps: 3000,
          fillSource: "pool",
          marketSource: "mantua",
          createdAt: new Date().toISOString(),
        },
        position: { id: "p1", contracts: q.fill.contracts, costUsdc: q.fill.usdc, status: "open" },
        cashUsdc: 225,
      }),
    });
  });
  await launchApp(page);
  await signIn(page);
  await openPremierLeague(page);
  const game = page.getByTestId("schedule-game").filter({ hasText: "Liverpool" }).first();
  await game.getByRole("button", { name: "Trade the draw" }).click();
  await page.getByTestId("ticket-mode-paper").click();

  const paper = page.getByTestId("paper-ticket");
  await expect(paper).toContainText("Liverpool v Everton");
  await expect(paper.locator("[data-side]")).toHaveCount(3);
  await expect(paper.locator("[data-side='2']")).toHaveAttribute("aria-pressed", "true");
  await paper.locator("[data-preset='25']").click();
  await expect(page.getByTestId("paper-you-get")).toContainText("if the game ends in a draw");
  await page.getByTestId("place-paper-trade").click();

  const recorded = page.getByTestId("paper-trade-recorded");
  await expect(recorded).toContainText("Paper trade recorded");
  await expect(recorded).toContainText("83.33 Draw contracts for $25.00");
  expect(asked.at(-1)).toEqual({ outcomeIndex: 2, providerEventId: "epl-2" });
  expect(placed).toEqual([{ outcomeIndex: 2 }]);
});

test("a combo takes legs from two leagues, and names a Draw leg for its game", async ({ page }) => {
  await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  const quoted: { providerEventId: string; outcomeIndex: number }[][] = [];
  await page.route("**/api/combos/quote", (route) => {
    const body = route.request().postDataJSON() as {
      legs: { providerEventId: string; outcomeIndex: number }[];
    };
    quoted.push(body.legs);
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ok: false, violations: [], legs: [] }),
    });
  });
  await launchApp(page);
  await signIn(page);

  // Leg 1: the home side of the NBA game still to be played.
  await leagues(page).getByRole("button", { name: "NBA", exact: true }).click();
  const nba = page.getByTestId("schedule-game").nth(1);
  // A game in play shows the button but cannot go in a combo.
  await expect(
    page.getByTestId("schedule-game").first().locator("[data-combo-side='0']"),
  ).toBeDisabled();
  await nba.locator("[data-combo-side='0']").click();

  // Leg 2: the Draw of a Premier League game.
  await openPremierLeague(page);
  const epl = page.getByTestId("schedule-game").filter({ hasText: "Liverpool" }).first();
  await epl.getByRole("button", { name: "Add the draw to a combo" }).click();

  await page.getByTestId("combo-entry").click();
  const legs = page.getByTestId("combo-legs").locator("li");
  await expect(legs).toHaveCount(2);
  await expect(legs.nth(1)).toContainText("Draw (Liverpool v Everton)");
  await expect(legs.nth(1)).not.toContainText("to beat");
  await expect(legs.nth(0)).toContainText("to beat");
});

test("Discover lists other leagues' market games, a soccer game with its Draw, and opens the Draw", async ({
  page,
}) => {
  await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  await launchApp(page);
  await openDiscover(page);

  // Chips for the leagues the list holds, by name.
  await expect(page.getByRole("button", { name: "Premier League", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "NBA", exact: true }).first()).toBeVisible();

  const soccer = page.getByTestId("discover-row").filter({ hasText: "Liverpool" }).first();
  await expect(soccer).toContainText("Premier League");
  // Home first, then away, then the Draw, each at its own pool's price.
  await expect(soccer.locator("[data-price-side]")).toHaveText(["LIV 47¢", "EVE 25¢", "Draw 29¢"]);

  await soccer.getByRole("button", { name: "Trade the draw" }).click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
  const ticket = page.getByTestId("trade-ticket");
  await expect(ticket).toContainText("Liverpool v Everton");
  await expect(ticket.locator("[data-side='2']")).toHaveAttribute("aria-pressed", "true");
});

test("Past markets name a drawn soccer game Draw, home side first, with its league chip", async ({
  page,
}) => {
  await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  await launchApp(page);
  await openDiscover(page);
  await page.getByTestId("browse-history-discover").click();
  await expect(page.getByTestId("history-page")).toBeVisible();

  const draw = page.getByTestId("history-row").first();
  await expect(draw).toHaveAttribute("data-tone", "draw");
  await expect(draw).toContainText("Liverpool v Everton");
  await expect(draw).toContainText("LIV 1 · EVE 1");
  await expect(page.getByTestId("history-outcome").first()).toHaveText("Draw");
  await expect(draw).toContainText("Draw contracts paid $1.00");
  await expect(page.getByRole("button", { name: "Premier League", exact: true })).toBeVisible();
});

test("Premier League: the Agent tab hands the game to the agent, naming the Draw", async ({
  page,
}) => {
  await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  await launchApp(page);
  await signIn(page);
  await openPremierLeague(page);

  const game = page.getByTestId("schedule-game").filter({ hasText: "Liverpool" }).first();
  await game.getByTestId("open-market").click();
  const market = page.getByTestId("schedule-market-page");
  await market.getByTestId("market-more").click();
  await market.getByRole("tab", { name: "Agent" }).click();
  await market.getByRole("button", { name: "Evaluate with your agent" }).click();
  await expect(page.getByText(/Evaluate the Liverpool v Everton game/).first()).toBeVisible();
  await expect(page.getByText(/home, away and the Draw/).first()).toBeVisible();
});
