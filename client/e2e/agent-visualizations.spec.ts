import { expect, test } from "@playwright/test";
import { launchApp, mockApi, openAgentChat, sendAgentPrompt, signIn } from "./harness.ts";
import {
  ANALYSIS,
  inReadingOrder,
  RESEARCH_FRAMES,
  sseBody,
  VENUES,
} from "./fixtures-visualizations.ts";

/**
 * Task 116 — the Sports Agent draws the same read-only charts as the
 * analyst, beside the cards it already had: nothing about a card, a pill
 * or the confirm step changes. The agent stream is scripted.
 */
const frames = [{ type: "session", sessionId: "s1" }, ...RESEARCH_FRAMES];

test.beforeEach(async ({ page }) => {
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
});

async function play(page: Parameters<typeof launchApp>[0], body: string) {
  await page.route("**/api/agent/chat", (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body }),
  );
  await launchApp(page);
  await signIn(page);
  await openAgentChat(page);
  await sendAgentPrompt(page);
}

test("the agent shows the charts and keeps its matchup card", async ({ page }) => {
  await play(page, sseBody(frames));
  await expect(page.getByText("The widest gap on the slate")).toBeVisible();

  // The existing card is still there, with its own numbers.
  const card = page.getByTestId("matchup-brief-card");
  await expect(card).toContainText("Philadelphia Eagles vs Dallas Cowboys");
  await expect(card).toContainText("Monitor");

  // The same charts the analyst draws from the same results.
  await expect(page.locator("[data-viz-id]")).toHaveCount(7);
  const probability = page.getByTestId("viz-matchup_probability");
  await expect(probability.locator('[data-source="mantua_model"]')).toContainText("68.0%");
  await expect(page.getByTestId("viz-divergence").getByRole("img")).toHaveCount(5);
  // The chart sits with the card of the read it came from.
  expect(await inReadingOrder(probability, card)).toBe(true);
  // Data reads that draw nothing stay source pills; a failed read stays an error.
  await expect(page.getByTestId("source-pill").first()).toBeVisible();
});

test("a consensus-served analysis draws no model, and a live one draws no chart", async ({
  page,
}) => {
  const consensus = { ...ANALYSIS, production: { source: "market consensus", model: null } };
  const live = {
    ...ANALYSIS,
    game: { ...ANALYSIS.game, providerEventId: "402" },
    brief: { ...ANALYSIS.brief, status: "live" },
  };
  await play(
    page,
    sseBody([
      { type: "session", sessionId: "s1" },
      { type: "tool_start", id: "c1", tool: "mantua_analyze_market", args: {} },
      { type: "tool_result", id: "c1", tool: "mantua_analyze_market", ok: true, data: consensus },
      { type: "tool_start", id: "c2", tool: "mantua_analyze_market", args: {} },
      { type: "tool_result", id: "c2", tool: "mantua_analyze_market", ok: true, data: live },
      { type: "text", delta: "Mantua is serving the market consensus here." },
      { type: "done" },
    ]),
  );
  await expect(page.getByText("serving the market consensus here")).toBeVisible();
  const probability = page.getByTestId("viz-matchup_probability");
  await expect(probability).toHaveCount(1);
  await expect(probability.locator('[data-source="mantua_model"]')).toHaveCount(0);
  await expect(probability.getByTestId("viz-model-status")).toContainText(
    "No Mantua model is served for this game: the number is the market consensus",
  );
  // Both analyses keep their cards; only the pregame one has charts.
  await expect(page.getByTestId("matchup-brief-card")).toHaveCount(2);
});

test("a soccer game's venue prices show its Draw beside the stored Draw line (D-183)", async ({
  page,
}) => {
  const quote = (bps: number, url: string) => ({
    bps,
    spreadBps: 100,
    liquidityUsd: null,
    updatedAt: null,
    live: false,
    url,
    gapVsBookPoints: Math.round((bps - 4700) / 10) / 10,
    comparison: "pregame",
    spreadLine: null,
    totalLine: null,
  });
  const result = {
    ...VENUES,
    league: "epl",
    games: [
      {
        providerEventId: "740001",
        matchup: "Brentford v Newcastle United",
        kickoffUtc: "2026-12-19T12:30:00.000Z",
        kickoffEastern: "Sat, Dec 19, 7:30 AM ET",
        phase: "pregame",
        favorite: "Brentford",
        favoriteSide: "home",
        bookBps: 4700,
        polymarket: quote(4950, "https://polymarket.com/event/epl-bre-new-2026-12-19"),
        kalshi: quote(4800, "https://kalshi.com/markets/kxeplgame"),
        venueGapPoints: 1.5,
        venueComparison: "pregame",
        draw: {
          bookBps: 2700,
          polymarket: { bps: 2500, comparison: "pregame", gapVsBookPoints: -2 },
          kalshi: { bps: 2300, comparison: "pregame", gapVsBookPoints: -4 },
        },
      },
    ],
  };
  await play(
    page,
    sseBody([
      { type: "session", sessionId: "s1" },
      { type: "tool_start", id: "p1", tool: "mantua_prediction_market_prices", args: {} },
      {
        type: "tool_result",
        id: "p1",
        tool: "mantua_prediction_market_prices",
        ok: true,
        data: result,
      },
      { type: "text", delta: "Both venues price the draw below the sportsbook." },
      { type: "done" },
    ]),
  );
  await expect(page.getByText("Both venues price the draw")).toBeVisible();
  const draw = page.getByTestId("venue-draw-row");
  await expect(draw).toContainText("Draw");
  await expect(draw).toContainText("27.0%");
  await expect(draw).toContainText("25.0%");
  await expect(draw).toContainText("23.0%");
  await expect(draw.getByRole("link").first()).toHaveAttribute(
    "href",
    "https://polymarket.com/event/epl-bre-new-2026-12-19",
  );
});
