import { expect, test } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";
import { read, sseBody, type Frame } from "./fixtures-visualizations.ts";

/**
 * Paper trading with no Mantua market (owner's spec 2026-12-13, D-182): the
 * agent prices the simulated fill from a matched Polymarket or Kalshi
 * market, names the one venue that priced it, lists the comparable markets
 * and says no real funds are used. With no usable venue the sportsbook line
 * prices it and is labelled indicative. The agent stream is scripted;
 * nothing reaches a model or a venue.
 */
const PORTFOLIO = {
  startingUsdc: 100,
  cashUsdc: 75.07,
  equityUsdc: 100,
  openPositions: 1,
  paperBudgetRemainingTodayUsd: 75,
};

const VENUE_TRADE = {
  placed: true,
  simulated: true,
  fill: {
    direction: "buy",
    outcomeLabel: "Buffalo Bills to win",
    matchup: "Miami Dolphins at Buffalo Bills",
    usdc: 24.93,
    contracts: 41,
    fillPriceBps: 6080,
    referencePriceBps: 5950,
    feeUsdc: 0.33,
    fillSource: "venue",
    marketSource: "kalshi",
    marketSourceLabel: "Kalshi",
    externalMarketId: "KXNFLGAME-26DEC20MIABUF",
    priceTimestamp: "2026-12-19T18:00:00.000Z",
    matchConfidence: "teams_and_date",
    estimatedSlippageBps: 50,
    pricingMethod: "order_book",
    executionMode: "paper",
    executablePrice: true,
    priceImpactBps: null,
    payoutIfWinUsdc: 41,
    potentialNetProfitUsdc: 16.07,
    maxLossUsdc: 24.93,
    thesis: "Bills at home off a bye against a banged up Miami line.",
    probabilityBps: 6400,
  },
  mantuaMarket: "none",
  comparableMarkets: [
    {
      source: "polymarket",
      label: "Polymarket",
      status: "available",
      externalMarketId: "nfl-mia-buf-2026-12-20",
      yesAskBps: 6200,
      volume: { value: 1_250_000, unit: "usd" },
      allInPriceBps: 6290,
      note: null,
    },
    {
      source: "kalshi",
      label: "Kalshi",
      status: "selected",
      externalMarketId: "KXNFLGAME-26DEC20MIABUF",
      yesAskBps: 6000,
      volume: { value: 84_000, unit: "contracts" },
      allInPriceBps: 6080,
      note: null,
    },
  ],
  sourceNote:
    "There is no active Mantua market for this game. Simulated at Kalshi's best ask with Kalshi's fee. The order book beyond that price was not read, so depth is unknown and a larger real order could fill worse.",
  disclosure: "Illustrative simulation. No real funds are used.",
  portfolio: PORTFOLIO,
};

const INDICATIVE_TRADE = {
  placed: true,
  simulated: true,
  fill: {
    direction: "buy",
    outcomeLabel: "Buffalo Bills to win",
    matchup: "Miami Dolphins at Buffalo Bills",
    usdc: 25,
    contracts: 40.21,
    fillPriceBps: 6217,
    referencePriceBps: 6200,
    feeUsdc: 0.0665,
    fillSource: "reference",
    marketSource: "sportsbook",
    marketSourceLabel: "Sportsbook consensus",
    externalMarketId: null,
    pricingMethod: "indicative",
    executionMode: "paper",
    executablePrice: false,
    priceImpactBps: null,
    payoutIfWinUsdc: 40.21,
    potentialNetProfitUsdc: 15.21,
    maxLossUsdc: 25,
    thesis: "Bills at home off a bye against a banged up Miami line.",
    probabilityBps: 6400,
  },
  mantuaMarket: "none",
  comparableMarkets: [
    {
      source: "polymarket",
      label: "Polymarket",
      status: "rejected",
      externalMarketId: "nfl-mia-buf-2026-12-20",
      yesAskBps: 6200,
      volume: { value: 1_250_000, unit: "usd" },
      allInPriceBps: null,
      note: "The Polymarket price is 600 seconds old, past the two minute limit.",
    },
    {
      source: "kalshi",
      label: "Kalshi",
      status: "no_market",
      externalMarketId: null,
      yesAskBps: null,
      volume: null,
      allInPriceBps: null,
      note: "No matching market on Kalshi for this game.",
    },
  ],
  sourceNote:
    "There is no active Mantua market for this game and no usable market on Polymarket or Kalshi. Priced from the sportsbook consensus line with the vig removed: indicative only, not a price anyone can trade at.",
  disclosure: "Illustrative simulation. No real funds are used.",
  portfolio: PORTFOLIO,
};

const turn = (data: unknown, text: string): Frame[] => [
  { type: "session", sessionId: "s1" },
  ...read("pt1", "mantua_paper_trade", data),
  { type: "text", delta: text },
  { type: "done" },
];

async function play(page: import("@playwright/test").Page, frames: Frame[]): Promise<void> {
  await mockApi(page, { termsAccepted: true });
  await page.route("**/api/agent/portfolio**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        address: "0x0eea000000000000000000000000000000009c03",
        balances: [],
        transactions: [],
        positions: [],
      }),
    }),
  );
  await page.route("**/api/agent/chat", (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body: sseBody(frames) }),
  );
  await launchApp(page);
  await signIn(page);
  await page.getByText("Create / Manage Sports Agent").first().click();
  // Any complete prompt sends; the scripted stream plays the paper trade.
  await page.getByTestId("agent-starter-prompt").first().click();
}

test("no Mantua market: the paper trade is priced from the better venue, which is named", async ({
  page,
}) => {
  await play(
    page,
    turn(
      VENUE_TRADE,
      "There is no active Mantua market for this game, so I simulated it at Kalshi's best ask. Illustrative simulation. No real funds are used.",
    ),
  );
  const card = page.getByTestId("paper-trade-card");
  await expect(card).toContainText("Paper buy · $24.93 of Buffalo Bills to win");
  await expect(card).toContainText("None active for this game");
  await expect(card).toContainText("Kalshi · KXNFLGAME-26DEC20MIABUF");
  await expect(card).toContainText("60.8¢ · Kalshi price");
  await expect(card).toContainText("Potential net profit");
  await expect(card).toContainText("$16.07");
  await expect(card).toContainText("Maximum loss");
  await expect(card).toContainText("depth not read");

  const comparable = page.getByTestId("paper-comparable-markets");
  await expect(comparable).toContainText("Polymarket");
  await expect(comparable).toContainText("ask 62.0¢ · $1.3M volume");
  await expect(comparable).toContainText("ask 60.0¢ · 84K contracts traded · priced this fill");
  // One venue's price fills; the midpoint of the two never appears.
  await expect(card).not.toContainText("61.9¢");
  await expect(card).not.toContainText(/average/i);

  await expect(page.getByTestId("paper-disclosure")).toHaveText(
    "Illustrative simulation. No real funds are used.",
  );
  await expect(card).toContainText("no USDC moved, nothing onchain");
  await page.screenshot({ path: "test-results/paper-external-market.png", fullPage: true });
});

test("no usable venue: the sportsbook line prices it and is labelled indicative", async ({
  page,
}) => {
  await play(
    page,
    turn(
      INDICATIVE_TRADE,
      "There is no active Mantua market and no usable Polymarket or Kalshi market, so this is priced from the sportsbook line. It is indicative only.",
    ),
  );
  const card = page.getByTestId("paper-trade-card");
  await expect(card).toContainText("62.2¢ · reference line, indicative");
  await expect(card).toContainText("indicative only, not a price anyone can trade at");
  const comparable = page.getByTestId("paper-comparable-markets");
  await expect(comparable).toContainText("past the two minute limit");
  await expect(comparable).toContainText("No matching market on Kalshi for this game.");
  await expect(card).not.toContainText("Reference market");
  await expect(page.getByTestId("paper-disclosure")).toBeVisible();
});
