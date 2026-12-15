import { expect, test, type Page, type Route } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";

/**
 * D-183 — the comparison page for every league: a Premier League market
 * page opens it on its own game and league, the Draw is priced as a third
 * side, and Mantua's row leads back to the game on its league's page.
 */
const leagues = (page: Page) => page.getByRole("navigation", { name: "Leagues" });
const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

const NOW = new Date().toISOString();
const STARTS = Math.floor(Date.now() / 1000) + 3 * 3600;

const row = (platform: string, label: string, priceBps: number) => ({
  platform,
  label,
  status: "ok",
  marketTitle: label,
  marketId: `${platform}-m`,
  url:
    platform === "kalshi"
      ? "https://kalshi.com/markets/kxeplgame"
      : `https://example.com/${platform}`,
  urlKind: platform === "kalshi" ? "listing" : "market",
  priceBps,
  priceBasis: "mid",
  bidBps: platform === "mantua" ? null : priceBps - 50,
  askBps: platform === "mantua" ? null : priceBps + 50,
  spreadBps: platform === "mantua" ? null : 100,
  liquidityUsd: null,
  volume: null,
  priceAsOf: NOW,
  priceAsOfBasis: platform === "mantua" ? "capture" : "read",
  live: false,
  fee: {
    rule: "Fee on record.",
    sources: [],
    scheduleVersion: null,
    ratesConfirmed: true,
    rateSource: null,
    caveat: null,
  },
  cost: { available: false, reason: "not priced in this test" },
  notes: [],
});

function comparison(draw: boolean) {
  return {
    providerEventId: "epl-2",
    matchup: "Liverpool v Everton",
    kickoffUtc: new Date(STARTS * 1000).toISOString(),
    kickoffEastern: "Sat, 3:00 PM ET",
    phase: "pregame",
    team: draw ? "Draw" : "Liverpool",
    opponent: draw ? "Liverpool" : "Everton",
    side: draw ? "draw" : "home",
    sideReason: "named in the search",
    platforms: [
      row("mantua", "Mantua", draw ? 2900 : 4700),
      row("polymarket", "Polymarket", draw ? 2700 : 4950),
      row("kalshi", "Kalshi", draw ? 2600 : 4800),
    ],
    historyPath: `/api/markets/aggregate/history?providerEventId=epl-2&side=${draw ? "draw" : "home"}&league=epl`,
    league: "epl",
    startsAtSec: STARTS,
    ...(draw ? { teamQuery: "Liverpool Everton" } : { drawQuery: "Liverpool Everton draw" }),
  };
}

test("a Premier League market page compares its game, with the Draw, and leads back to it", async ({
  page,
}) => {
  await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  const searches: URLSearchParams[] = [];
  await page.route("**/api/markets/aggregate?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    searches.push(params);
    const draw = (params.get("q") ?? "").toLowerCase().includes("draw");
    return json(route, {
      status: "ok",
      query: params.get("q"),
      league: "epl",
      stakeUsd: 100,
      checkedAt: NOW,
      results: [comparison(draw)],
      notes: [],
    });
  });
  await page.route("**/api/markets/aggregate/history?**", (route) =>
    // As the real route answers a game with no history.
    route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: "none", code: "NOT_FOUND" }),
    }),
  );
  await launchApp(page);
  await signIn(page);
  await leagues(page).getByRole("button", { name: "Soccer", exact: true }).click();
  await page
    .getByRole("list", { name: "Soccer leagues" })
    .getByRole("button", { name: /Premier League/ })
    .click();
  const game = page.getByTestId("schedule-game").filter({ hasText: "Liverpool" }).first();
  await game.getByTestId("open-market").click();
  await page.getByTestId("schedule-market-page").getByTestId("market-compare").click();

  // The comparison opens on this game, read from its own league.
  await expect(page.getByRole("heading", { name: "Compare platforms" })).toBeVisible();
  await expect(page.getByTestId("compare-search")).toHaveValue(/Liverpool|Everton/);
  expect(searches.at(-1)?.get("league")).toBe("epl");
  const result = page.getByTestId("compare-result");
  await expect(result.getByRole("heading", { name: "Liverpool v Everton" })).toBeVisible();
  await expect(result.getByTestId("compare-team")).toHaveText("Liverpool");
  await expect(result.getByRole("link", { name: /Kalshi's Premier League games/ })).toHaveAttribute(
    "href",
    "https://kalshi.com/markets/kxeplgame",
  );

  // The Draw, priced on every platform.
  await result.getByTestId("compare-draw").click();
  await expect(result.getByTestId("compare-team")).toHaveText("the Draw");
  expect(searches.at(-1)?.get("q")).toBe("Liverpool Everton draw");
  expect(searches.at(-1)?.get("league")).toBe("epl");
  await expect(result.getByTestId("platform-mantua").getByTestId("price")).toHaveText("29¢");
  await expect(result.getByTestId("platform-kalshi").getByTestId("price")).toHaveText("26¢");
  await expect(result.getByTestId("compare-draw")).toHaveCount(0);

  // Mantua's row opens the game on the Premier League page.
  await result.getByTestId("open-mantua").click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
  await expect(page.getByTestId("trade-ticket")).toContainText("Liverpool v Everton");
});
