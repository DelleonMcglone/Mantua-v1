import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { quotePaperTrade } = await import("./paper-quote.ts");
const { MarketClosedError, MarketUnfundedError, NoMarketError } =
  await import("../sports/market-trade-build.ts");
type Deps = import("./paper-quote.ts").PaperQuoteDeps;
type EventRead = import("./paper-quote.ts").PaperEventRead;

const KICKOFF = Date.parse("2026-11-08T18:00:00Z");
const NOW = KICKOFF - 3600e3;
const MARKET: `0x${string}` = `0x${"ab".repeat(32)}`;

const event = (over: Partial<EventRead> = {}): EventRead => ({
  providerEventId: "401",
  league: "nfl",
  status: "scheduled",
  startsAt: new Date(KICKOFF),
  homeTeam: "Browns",
  awayTeam: "Steelers",
  homeWinProbabilityBps: 6200,
  marketIds: { 0: null, 1: null },
  ...over,
});

function deps(over: Partial<Deps> = {}): Deps {
  return {
    event: () => Promise.resolve(event()),
    pool: () => Promise.resolve(null),
    poolQuote: () => Promise.reject(new Error("not expected")),
    now: () => NOW,
    ...over,
  };
}

describe("quotePaperTrade", () => {
  it("prices from the reference line when no market exists, labelled as such", async () => {
    const q = await quotePaperTrade(deps(), {
      providerEventId: "401",
      outcomeIndex: 1,
      direction: "buy",
      amount: 25,
    });
    assert.equal(q.tradable.ok, true);
    assert.equal(q.referencePriceBps, 3800, "the away side is the complement");
    assert.equal(q.referenceSource, "reference");
    assert.equal(q.fillSource, "reference");
    assert.equal(q.priceImpactBps, null);
    assert.equal(q.outcomeLabel, "Steelers to win");
    assert.equal(q.matchup, "Steelers at Browns");
    assert.ok(q.fill && q.fill.contracts > 0);
    assert.equal(q.payoutIfWinUsdc, Math.round(q.fill.contracts * 100) / 100);
    assert.equal(q.note, null);
  });

  it("uses the real quoter and the pool's depth when a market exists", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(event({ marketIds: { 0: MARKET, 1: null } })),
        pool: () => Promise.resolve({ priceBps: 6000, depthUsdc: 4000 }),
        poolQuote: (a) => {
          assert.equal(a.amountRaw, 25_000_000n);
          return Promise.resolve({
            marketId: MARKET,
            marketAddress: "0x1",
            yesToken: "0x2",
            quote: {
              amountIn: "25000000",
              amountOut: "40000000",
              amountOutMinimum: "39000000",
              effectivePriceBps: 6250,
            },
            fee: {
              feePips: 2660,
              ratePips: 7000,
              probabilityBps: 6000,
              playoffs: false,
              stale: false,
              feeRaw: "66500",
              feeUsdcRaw: "66500",
              breakdown: {} as never,
            },
          });
        },
      }),
      { providerEventId: "401", outcomeIndex: 0, direction: "buy", amount: 25 },
    );
    assert.equal(q.fillSource, "pool");
    assert.equal(q.referencePriceBps, 6000, "the pool mark, not the book line");
    assert.equal(q.referenceSource, "pool");
    assert.ok(q.fill);
    assert.equal(q.fill.contracts, 40);
    assert.equal(q.fill.fillPriceBps, 6250);
    assert.equal(q.priceImpactBps, 250);
    assert.equal(q.depthUsdc, 4000);
    assert.equal(q.marketId, MARKET);
  });

  it("falls back to the reference line when the market has no pool yet, with a note", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(event({ marketIds: { 0: MARKET, 1: null } })),
        poolQuote: () => Promise.reject(new NoMarketError("401")),
      }),
      { providerEventId: "401", outcomeIndex: 0, direction: "buy", amount: 25 },
    );
    assert.equal(q.tradable.ok, true);
    assert.equal(q.fillSource, "reference");
    assert.match(q.note ?? "", /reference line/);
  });

  it("D-189: an unfunded pool's price is never used; the fallback prices from the line", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(event({ marketIds: { 0: MARKET, 1: null } })),
        // A stored pool price on an unfunded market: not a tradable price.
        pool: () => Promise.resolve({ priceBps: 5000, depthUsdc: 0 }),
        poolQuote: () => Promise.reject(new MarketUnfundedError("401", "not funded")),
      }),
      { providerEventId: "401", outcomeIndex: 0, direction: "buy", amount: 25 },
    );
    assert.equal(q.tradable.ok, true);
    assert.equal(q.fillSource, "reference");
    assert.equal(q.referencePriceBps, 6200, "the sportsbook line, not the pool's 5000");
    assert.equal(q.referenceSource, "reference");
  });

  it("is closed when the builder says the market is closed, final, or 12 h past kickoff", async () => {
    const closed = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(event({ marketIds: { 0: MARKET, 1: null } })),
        poolQuote: () => Promise.reject(new MarketClosedError("401", "FINAL")),
      }),
      { providerEventId: "401", outcomeIndex: 0, direction: "buy", amount: 25 },
    );
    assert.equal(closed.tradable.ok, false);
    assert.equal(closed.fill, null);
    const final = await quotePaperTrade(
      deps({ event: () => Promise.resolve(event({ status: "final" })) }),
      {
        providerEventId: "401",
        outcomeIndex: 0,
        direction: "buy",
        amount: 25,
      },
    );
    assert.equal(final.tradable.ok, false);
    const late = await quotePaperTrade(deps({ now: () => KICKOFF + 13 * 3600e3 }), {
      providerEventId: "401",
      outcomeIndex: 0,
      direction: "buy",
      amount: 25,
    });
    assert.equal(late.tradable.ok, false);
  });

  it("an unknown game or a bad amount is not tradable", async () => {
    const none = await quotePaperTrade(deps({ event: () => Promise.resolve(null) }), {
      providerEventId: "9",
      outcomeIndex: 0,
      direction: "buy",
      amount: 25,
    });
    assert.equal(none.tradable.ok ? null : none.tradable.code, "unknown_event");
    const tiny = await quotePaperTrade(deps(), {
      providerEventId: "401",
      outcomeIndex: 0,
      direction: "buy",
      amount: 0.1,
    });
    assert.equal(tiny.tradable.ok, false);
  });

  it("a sell is priced at the side's line with the fee on the proceeds", async () => {
    const q = await quotePaperTrade(deps(), {
      providerEventId: "401",
      outcomeIndex: 0,
      direction: "sell",
      amount: 10,
    });
    assert.equal(q.tradable.ok, true);
    assert.ok(q.fill);
    assert.equal(q.fill.contracts, 10);
    assert.ok(q.fill.usdc < 6.2 && q.fill.usdc > 6.1);
    assert.equal(q.payoutIfWinUsdc, null);
  });

  // ── D-182: no Mantua market → Polymarket or Kalshi → the sportsbook line ──

  type VenueGame = import("../sports/prediction-markets.ts").VenueGame;
  type VenueRead = import("./paper-external.ts").PaperVenueRead;
  const nflEvent = (over: Partial<EventRead> = {}): EventRead =>
    event({
      homeTeam: "Cleveland Browns",
      awayTeam: "Pittsburgh Steelers",
      homeTeamKey: "nfl:CLE",
      awayTeamKey: "nfl:PIT",
      ...over,
    });
  const game = (venue: "polymarket" | "kalshi", over: Partial<VenueGame> = {}): VenueGame => ({
    venue,
    id: venue === "polymarket" ? "nfl-pit-cle-2026-11-08" : "KXNFLGAME-26NOV08PITCLE",
    title: "Steelers at Browns",
    url: `https://example.test/${venue}`,
    gameStartUtc: venue === "polymarket" ? new Date(KICKOFF).toISOString() : null,
    gameDateEastern: venue === "kalshi" ? "2026-11-08" : null,
    awayLabel: venue === "polymarket" ? "Steelers" : "PIT",
    homeLabel: venue === "polymarket" ? "Browns" : "CLE",
    homeBps: 6150,
    awayBps: 3850,
    homeBidBps: 6100,
    homeAskBps: 6200,
    awayBidBps: 3800,
    awayAskBps: 3900,
    bookSide: venue === "polymarket" ? "away" : "both",
    liquidityUsd: venue === "polymarket" ? 40_000 : null,
    volumeUsd: 500_000,
    updatedAt: null,
    live: false,
    acceptingOrders: true,
    spread: null,
    total: null,
    ...over,
  });
  const venueRead = (over: Partial<VenueRead> = {}): VenueRead => ({
    polymarket: game("polymarket"),
    kalshi: game("kalshi"),
    listed: { polymarket: true, kalshi: true },
    notes: {},
    readAtMs: NOW - 10_000,
    ...over,
  });
  const BUY = { providerEventId: "401", outcomeIndex: 0, direction: "buy", amount: 25 } as const;

  it("with no Mantua market, fills from the matched venue with the better price and names it", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(nflEvent()),
        venues: () =>
          Promise.resolve(
            venueRead({ kalshi: game("kalshi", { homeBidBps: 5900, homeAskBps: 6000 }) }),
          ),
      }),
      BUY,
    );
    assert.equal(q.tradable.ok, true);
    assert.equal(q.mantuaMarket, "none");
    assert.equal(q.fillSource, "venue");
    assert.equal(q.marketSource, "kalshi");
    assert.equal(q.externalMarketId, "KXNFLGAME-26NOV08PITCLE");
    assert.equal(q.pricingMethod, "order_book");
    assert.equal(q.executionMode, "paper");
    assert.equal(q.executablePrice, true);
    assert.equal(q.matchConfidence, "teams_and_date");
    assert.equal(q.priceTimestamp, new Date(NOW - 10_000).toISOString());
    assert.equal(q.referencePriceBps, 5950, "the venue's own mid, not the sportsbook line");
    assert.equal(q.estimatedSlippageBps, 50);
    assert.equal(q.depthUsdc, null, "the book beyond the ask is not read, so no depth is stated");
    assert.equal(q.priceImpactBps, null);
    assert.ok(q.fill && q.fill.usdc <= 25);
    assert.equal(q.maxLossUsdc, Math.round(q.fill.usdc * 100) / 100);
    assert.equal(
      q.potentialNetProfitUsdc,
      Math.round((q.fill.contracts - q.fill.usdc) * 100) / 100,
    );
    assert.deepEqual(
      q.comparableMarkets.map((m) => [m.source, m.status, m.yesAskBps]),
      [
        ["polymarket", "available", 6200],
        ["kalshi", "selected", 6000],
      ],
    );
    assert.match(q.sourceNote ?? "", /no active Mantua market/);
  });

  it("works with no Mantua market and no sportsbook line when a venue matches", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(nflEvent({ homeWinProbabilityBps: null })),
        venues: () => Promise.resolve(venueRead({ kalshi: null })),
      }),
      BUY,
    );
    assert.equal(q.tradable.ok, true);
    assert.equal(q.marketSource, "polymarket");
  });

  it("falls back to the sportsbook line, labelled indicative, when both venues are refused", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(nflEvent()),
        venues: () =>
          Promise.resolve(
            venueRead({
              readAtMs: NOW - 10 * 60_000, // stale
            }),
          ),
      }),
      BUY,
    );
    assert.equal(q.tradable.ok, true);
    assert.equal(q.fillSource, "reference");
    assert.equal(q.marketSource, "sportsbook");
    assert.equal(q.pricingMethod, "indicative");
    assert.equal(q.executablePrice, false);
    assert.equal(q.priceImpactBps, null);
    assert.match(q.sourceNote ?? "", /indicative only, not a price anyone can trade at/);
    assert.deepEqual(
      q.comparableMarkets.map((m) => m.status),
      ["rejected", "rejected"],
    );
    assert.match(q.comparableMarkets[0]?.note ?? "", /seconds old/);
  });

  it("refuses, with each venue's reason, when nothing prices the game", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(nflEvent({ homeWinProbabilityBps: null })),
        venues: () =>
          Promise.resolve(
            venueRead({ polymarket: null, kalshi: game("kalshi", { homeAskBps: null }) }),
          ),
      }),
      BUY,
    );
    if (q.tradable.ok) throw new Error("expected a refusal");
    assert.equal(q.tradable.code, "unpriced");
    assert.match(q.tradable.reason, /No matching market on Polymarket/);
    assert.match(q.tradable.reason, /Kalshi returned no ask/);
    assert.equal(q.fill, null);
  });

  it("never consults a venue when Mantua's pool quotes", async () => {
    let read = 0;
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(nflEvent({ marketIds: { 0: MARKET, 1: null } })),
        pool: () => Promise.resolve({ priceBps: 6100, depthUsdc: 5000 }),
        poolQuote: () =>
          Promise.resolve({
            quote: { amountIn: "25000000", amountOut: "40000000" },
            fee: { feeUsdcRaw: "60000" },
          } as never),
        venues: () => {
          read += 1;
          return Promise.resolve(venueRead());
        },
      }),
      BUY,
    );
    assert.equal(q.fillSource, "pool");
    assert.equal(q.marketSource, "mantua");
    assert.equal(q.pricingMethod, "pool_quote");
    assert.equal(q.mantuaMarket, "active");
    assert.equal(read, 0);
  });

  it("keeps a venue position on its venue: priced there even when the other is cheaper", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(nflEvent()),
        venues: () =>
          Promise.resolve(
            venueRead({ kalshi: game("kalshi", { homeBidBps: 5900, homeAskBps: 6000 }) }),
          ),
      }),
      { ...BUY, pinned: "polymarket" },
    );
    assert.equal(q.marketSource, "polymarket");
    assert.deepEqual(
      q.comparableMarkets.map((m) => m.source),
      ["polymarket"],
    );
  });

  it("refuses rather than re-price a venue position from another source", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(nflEvent()),
        venues: () => Promise.resolve(venueRead({ polymarket: null })),
      }),
      { ...BUY, direction: "sell", amount: 10, pinned: "polymarket" },
    );
    if (q.tradable.ok) throw new Error("expected a refusal");
    assert.match(q.tradable.reason, /priced from Polymarket/);
    assert.equal(q.fill, null);
  });

  it("leaves a sportsbook position on the line when a venue later lists the game", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(nflEvent()),
        venues: () => Promise.resolve(venueRead()),
      }),
      { ...BUY, pinned: "sportsbook" },
    );
    assert.equal(q.marketSource, "sportsbook");
    assert.equal(q.fillSource, "reference");
  });

  it("a venue read that throws is not a price: the line prices it", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(nflEvent()),
        venues: () => Promise.reject(new Error("network")),
      }),
      BUY,
    );
    assert.equal(q.marketSource, "sportsbook");
  });

  it("a closed game stays closed whatever a venue quotes", async () => {
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(nflEvent({ status: "final" })),
        venues: () => Promise.resolve(venueRead()),
      }),
      BUY,
    );
    assert.ok(!q.tradable.ok && q.tradable.code === "closed");
  });
});

describe("quotePaperTrade on a schedule league's game (D-183)", () => {
  const soccer = (over: Partial<EventRead> = {}): EventRead =>
    event({
      league: "epl",
      homeTeam: "Liverpool",
      awayTeam: "Everton",
      homeWinProbabilityBps: null,
      threeWay: true,
      lineBps: { 0: 4700, 1: 2400, 2: 2900 },
      marketIds: { 0: null, 1: null, 2: null },
      ...over,
    });

  it("prices each side from its own line: the away side is not the home side's complement", async () => {
    const d = deps({ event: () => Promise.resolve(soccer()) });
    const args = { providerEventId: "401", direction: "buy" as const, amount: 25 };
    const away = await quotePaperTrade(d, { ...args, outcomeIndex: 1 });
    assert.equal(away.referencePriceBps, 2400);
    assert.equal(away.matchup, "Liverpool v Everton");
    const draw = await quotePaperTrade(d, { ...args, outcomeIndex: 2 });
    assert.equal(draw.tradable.ok, true);
    assert.equal(draw.outcomeLabel, "Draw");
    assert.equal(draw.referencePriceBps, 2900);
    assert.equal(draw.fillSource, "reference");
    assert.equal(draw.executablePrice, false, "a line is indicative, never executable");
  });

  it("uses the Draw market's own pool when it exists", async () => {
    let asked: number | null = null;
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(soccer({ marketIds: { 0: null, 1: null, 2: MARKET } })),
        pool: () => Promise.resolve({ priceBps: 3000, depthUsdc: 500 }),
        poolQuote: (a) => {
          asked = a.outcomeIndex;
          return Promise.reject(new NoMarketError("401"));
        },
      }),
      { providerEventId: "401", outcomeIndex: 2, direction: "buy", amount: 10 },
    );
    assert.equal(asked, 2, "the real quoter is asked for the Draw market");
    assert.equal(q.marketId, MARKET);
    assert.equal(q.referencePriceBps, 3000, "the pool's mark, not the line");
  });

  it("has no price without a pool or a line, and never invents one", async () => {
    const q = await quotePaperTrade(
      deps({ event: () => Promise.resolve(soccer({ lineBps: { 0: null, 1: null, 2: null } })) }),
      { providerEventId: "401", outcomeIndex: 0, direction: "buy", amount: 10 },
    );
    assert.equal(q.tradable.ok, false);
    assert.equal(q.fill, null);
  });

  it("refuses a Draw on a game that cannot end level", async () => {
    const q = await quotePaperTrade(deps(), {
      providerEventId: "401",
      outcomeIndex: 2,
      direction: "buy",
      amount: 10,
    });
    assert.deepEqual(q.tradable, {
      ok: false,
      code: "unpriced",
      reason: "This game has no Draw market: one side or the other wins it.",
    });
  });

  it("asks Polymarket and Kalshi about a three-way game, and keeps the line when neither matches", async () => {
    let read = 0;
    const q = await quotePaperTrade(
      deps({
        event: () => Promise.resolve(soccer()),
        venues: () => {
          read += 1;
          return Promise.resolve(null);
        },
      }),
      { providerEventId: "401", outcomeIndex: 0, direction: "buy", amount: 10 },
    );
    assert.equal(read, 1);
    assert.equal(q.fillSource, "reference");
    assert.equal(q.referencePriceBps, 4700);
  });
});
