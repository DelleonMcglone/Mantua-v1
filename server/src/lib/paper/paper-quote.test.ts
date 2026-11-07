import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { quotePaperTrade } = await import("./paper-quote.ts");
const { MarketClosedError, NoMarketError } = await import("../sports/market-trade-build.ts");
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
});
