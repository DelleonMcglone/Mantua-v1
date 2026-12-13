/**
 * Paper trading with no Mantua market (D-182): matching an outside market
 * to the game, refusing what is not the same bet or not a current price,
 * the fill at one venue's own price, and which venue fills.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const {
  MAX_VENUE_PRICE_AGE_MS,
  comparableRow,
  moneylineReference,
  selectVenue,
  sourceConflict,
  validateExternalMatch,
  venueBuyFill,
  venueCandidate,
  venueCandidates,
  venueSellFill,
} = await import("./paper-external.ts");
const { venueFeeRule } = await import("../aggregator/venue-fees.ts");
type VenueGame = import("../sports/prediction-markets.ts").VenueGame;
type Read = import("./paper-external.ts").PaperVenueRead;
type Event = import("./paper-external.ts").PaperVenueEvent;

const KICKOFF = Date.parse("2026-12-20T18:00:00Z");
const NOW = KICKOFF - 24 * 3600e3;

const EVENT: Event = {
  homeTeam: "Buffalo Bills",
  awayTeam: "Miami Dolphins",
  homeTeamKey: "nfl:BUF",
  awayTeamKey: "nfl:MIA",
  startsAt: new Date(KICKOFF),
  status: "scheduled",
};

const poly = (over: Partial<VenueGame> = {}): VenueGame => ({
  venue: "polymarket",
  id: "nfl-mia-buf-2026-12-20",
  title: "Dolphins vs. Bills",
  url: "https://polymarket.com/event/nfl-mia-buf-2026-12-20",
  gameStartUtc: new Date(KICKOFF).toISOString(),
  gameDateEastern: null,
  awayLabel: "Dolphins",
  homeLabel: "Bills",
  homeBps: 6150,
  awayBps: 3850,
  homeBidBps: 6100,
  homeAskBps: 6200,
  awayBidBps: 3800,
  awayAskBps: 3900,
  bookSide: "away",
  liquidityUsd: 50_000,
  volumeUsd: 1_250_000,
  updatedAt: null,
  live: false,
  acceptingOrders: true,
  spread: null,
  total: null,
  ...over,
});

const kalshi = (over: Partial<VenueGame> = {}): VenueGame => ({
  venue: "kalshi",
  id: "KXNFLGAME-26DEC20MIABUF",
  title: "MIA at BUF (2026-12-20)",
  url: "https://kalshi.com/markets/kxnflgame",
  gameStartUtc: null,
  gameDateEastern: "2026-12-20",
  awayLabel: "MIA",
  homeLabel: "BUF",
  homeBps: 6150,
  awayBps: 3850,
  homeBidBps: 6100,
  homeAskBps: 6200,
  awayBidBps: 3800,
  awayAskBps: 3900,
  bookSide: "both",
  liquidityUsd: null,
  volumeUsd: 84_000,
  updatedAt: null,
  live: false,
  acceptingOrders: true,
  spread: null,
  total: null,
  ...over,
});

const read = (over: Partial<Read> = {}): Read => ({
  polymarket: poly(),
  kalshi: kalshi(),
  listed: { polymarket: true, kalshi: true },
  notes: {},
  readAtMs: NOW - 5_000,
  ...over,
});

const BUY = { outcomeIndex: 0 as const, direction: "buy" as const, amount: 25, nowMs: NOW };
const ctx = { nowMs: NOW, readAtMs: NOW - 5_000 };

describe("validateExternalMatch", () => {
  it("accepts the same moneyline: Polymarket by kickoff, Kalshi by date", () => {
    assert.deepEqual(validateExternalMatch(EVENT, moneylineReference(poly()), ctx), {
      ok: true,
      confidence: "teams_and_kickoff",
    });
    assert.deepEqual(validateExternalMatch(EVENT, moneylineReference(kalshi()), ctx), {
      ok: true,
      confidence: "teams_and_date",
    });
  });

  it("never matches a moneyline to a spread or a total", () => {
    for (const marketType of ["spread", "total"] as const) {
      const r = validateExternalMatch(EVENT, { ...moneylineReference(poly()), marketType }, ctx);
      assert.equal(!r.ok && r.code, "market_type");
    }
  });

  it("refuses a contract with different settlement rules", () => {
    const r = validateExternalMatch(
      EVENT,
      { ...moneylineReference(kalshi()), settlement: "other" },
      ctx,
    );
    assert.equal(!r.ok && r.code, "settlement");
  });

  it("refuses different teams, and home and away swapped", () => {
    const other = validateExternalMatch(
      EVENT,
      moneylineReference(poly({ homeLabel: "Jets" })),
      ctx,
    );
    assert.equal(!other.ok && other.code, "teams");
    const swapped = validateExternalMatch(
      EVENT,
      moneylineReference(kalshi({ homeLabel: "MIA", awayLabel: "BUF" })),
      ctx,
    );
    assert.equal(!swapped.ok && swapped.code, "teams");
  });

  it("refuses another kickoff or another date for the same teams", () => {
    const later = validateExternalMatch(
      EVENT,
      moneylineReference(poly({ gameStartUtc: new Date(KICKOFF + 7 * 86400e3).toISOString() })),
      ctx,
    );
    assert.equal(!later.ok && later.code, "kickoff");
    const otherDay = validateExternalMatch(
      EVENT,
      moneylineReference(kalshi({ gameDateEastern: "2026-12-27" })),
      ctx,
    );
    assert.equal(!otherDay.ok && otherDay.code, "kickoff");
  });

  it("refuses a market that is not taking orders", () => {
    const r = validateExternalMatch(
      EVENT,
      moneylineReference(poly({ acceptingOrders: false })),
      ctx,
    );
    assert.equal(!r.ok && r.code, "status");
  });

  it("refuses a venue in play while Mantua's schedule is pregame", () => {
    const r = validateExternalMatch(EVENT, moneylineReference(poly({ live: true })), ctx);
    assert.equal(!r.ok && r.code, "game_state");
  });

  it("refuses a stale price and a price with no read time", () => {
    const stale = validateExternalMatch(EVENT, moneylineReference(poly()), {
      nowMs: NOW,
      readAtMs: NOW - MAX_VENUE_PRICE_AGE_MS - 1,
    });
    assert.equal(!stale.ok && stale.code, "stale");
    const untimed = validateExternalMatch(EVENT, moneylineReference(poly()), {
      nowMs: NOW,
      readAtMs: null,
    });
    assert.equal(!untimed.ok && untimed.code, "stale");
    const fresh = validateExternalMatch(EVENT, moneylineReference(poly()), {
      nowMs: NOW,
      readAtMs: NOW - MAX_VENUE_PRICE_AGE_MS,
    });
    assert.equal(fresh.ok, true);
  });
});

describe("venue fills", () => {
  const rule = (venue: "polymarket" | "kalshi") => {
    const r = venueFeeRule(venue, NOW);
    if (!r.available) throw new Error(`${venue} has no fee schedule on record`);
    return r.params;
  };

  it("buys at the ask with the fee on top, inside the stake", () => {
    for (const venue of ["polymarket", "kalshi"] as const) {
      const f = venueBuyFill(venue, 25, 6200, rule(venue));
      assert.ok(f, venue);
      assert.ok(f.usdc <= 25 + 1e-9, `${venue}: total ${String(f.usdc)} stays inside the stake`);
      assert.ok(f.feeUsdc > 0);
      assert.ok(
        Math.abs(f.usdc - (f.contracts * 0.62 + f.feeUsdc)) < 1e-6,
        "total = contracts at the ask + fee",
      );
      assert.ok(f.fillPriceBps > 6200, "the all-in price is above the ask");
    }
  });

  it("sells whole contracts only on Kalshi", () => {
    const f = venueBuyFill("kalshi", 25, 6200, rule("kalshi"));
    assert.ok(f && Number.isInteger(f.contracts));
  });

  it("returns no fill when the stake is under one Kalshi contract", () => {
    assert.equal(venueBuyFill("kalshi", 0.5, 6200, rule("kalshi")), null);
  });

  it("sells at the bid with the fee taken from the proceeds", () => {
    const f = venueSellFill(40, 6100, rule("polymarket"));
    assert.ok(f);
    assert.ok(Math.abs(f.usdc - (40 * 0.61 - f.feeUsdc)) < 1e-6);
    assert.ok(f.fillPriceBps < 6100);
  });
});

describe("venueCandidate", () => {
  it("fills at the venue's own ask and records what the fill carries", () => {
    const c = venueCandidate(EVENT, "polymarket", read(), BUY);
    if (c.status !== "ok") throw new Error(`refused: ${c.reason}`);
    assert.equal(c.externalMarketId, "nfl-mia-buf-2026-12-20");
    assert.equal(c.askBps, 6200);
    assert.equal(c.referenceBps, 6150, "the reference price is the mid");
    assert.equal(c.estimatedSlippageBps, 50, "ask less mid");
    assert.equal(c.matchConfidence, "teams_and_kickoff");
    assert.equal(c.priceTimestamp, new Date(NOW - 5_000).toISOString());
    assert.deepEqual(c.volume, { value: 1_250_000, unit: "usd" });
  });

  it("prices the away side from the away book", () => {
    const c = venueCandidate(EVENT, "kalshi", read(), { ...BUY, outcomeIndex: 1 });
    assert.equal(c.status === "ok" && c.askBps, 3900);
    assert.deepEqual(c.status === "ok" && c.volume, { value: 84_000, unit: "contracts" });
  });

  it("never invents a price: no ask, no fill", () => {
    const c = venueCandidate(EVENT, "kalshi", read({ kalshi: kalshi({ homeAskBps: null }) }), BUY);
    assert.equal(c.status !== "ok" && c.code, "no_price");
  });

  it("refuses a placeholder book", () => {
    const c = venueCandidate(
      EVENT,
      "kalshi",
      read({ kalshi: kalshi({ homeBidBps: 100, homeAskBps: 9800 }) }),
      BUY,
    );
    assert.equal(c.status !== "ok" && c.code, "wide_book");
  });

  it("refuses a trade larger than the liquidity the venue reports", () => {
    const c = venueCandidate(
      EVENT,
      "polymarket",
      read({ polymarket: poly({ liquidityUsd: 20 }) }),
      BUY,
    );
    assert.equal(c.status !== "ok" && c.code, "liquidity");
  });

  it("refuses when no fee schedule is on record", () => {
    const c = venueCandidate(EVENT, "polymarket", read(), BUY, (venue) => ({
      available: false,
      venue,
      reason: "no fee schedule on record for this date",
    }));
    assert.equal(c.status !== "ok" && c.code, "fee");
  });

  it("says no market, and says unavailable when the venue could not be read", () => {
    const none = venueCandidate(EVENT, "polymarket", read({ polymarket: null }), BUY);
    assert.equal(none.status, "no_market");
    const down = venueCandidate(
      EVENT,
      "kalshi",
      read({ kalshi: null, listed: { polymarket: true, kalshi: false }, notes: { kalshi: "503" } }),
      BUY,
    );
    assert.equal(down.status, "unavailable");
  });

  it("refuses a stale read", () => {
    const c = venueCandidate(EVENT, "polymarket", read({ readAtMs: NOW - 10 * 60_000 }), BUY);
    assert.equal(c.status !== "ok" && c.code, "stale");
  });
});

describe("selectVenue", () => {
  it("a buy fills at the venue with the lower all-in price, and only that venue's price", () => {
    const cands = venueCandidates(
      EVENT,
      read({ kalshi: kalshi({ homeBidBps: 5950, homeAskBps: 6000 }) }),
      BUY,
    );
    const chosen = selectVenue(cands, "buy");
    assert.equal(chosen?.venue, "kalshi");
    const polyC = cands.find((c) => c.venue === "polymarket");
    assert.ok(polyC?.status === "ok" && chosen);
    // The fill is Kalshi's own all-in price, not a blend of the two.
    const average = Math.round((polyC.fill.fillPriceBps + chosen.fill.fillPriceBps) / 2);
    assert.notEqual(chosen.fill.fillPriceBps, average);
    assert.ok(chosen.fill.fillPriceBps < polyC.fill.fillPriceBps);
    assert.equal(comparableRow(chosen, chosen.venue).status, "selected");
    assert.equal(comparableRow(polyC, chosen.venue).status, "available");
  });

  it("a sell fills at the venue with the higher net price", () => {
    const sell = { ...BUY, direction: "sell" as const, amount: 20 };
    const cands = venueCandidates(
      EVENT,
      read({
        polymarket: poly({
          homeBidBps: 6300,
          homeAskBps: 6400,
          awayBidBps: 3600,
          awayAskBps: 3700,
        }),
      }),
      sell,
    );
    assert.equal(selectVenue(cands, "sell")?.venue, "polymarket");
  });

  it("uses the one venue that passed when the other was refused", () => {
    const cands = venueCandidates(
      EVENT,
      read({ polymarket: poly({ acceptingOrders: false }) }),
      BUY,
    );
    assert.equal(selectVenue(cands, "buy")?.venue, "kalshi");
    assert.equal(comparableRow(cands[0], "kalshi").status, "rejected");
  });

  it("picks nothing when no venue has a usable price", () => {
    const cands = venueCandidates(EVENT, read({ polymarket: null, kalshi: null }), BUY);
    assert.equal(selectVenue(cands, "buy"), null);
  });
});

describe("sourceConflict", () => {
  it("keeps a venue position on its own venue", () => {
    assert.equal(sourceConflict("polymarket", "polymarket"), null);
    assert.match(sourceConflict("polymarket", "kalshi") ?? "", /priced from Polymarket/);
    assert.match(sourceConflict("kalshi", "sportsbook") ?? "", /priced from Kalshi/);
    assert.match(sourceConflict("sportsbook", "polymarket") ?? "", /Sportsbook consensus/);
  });

  it("leaves Mantua and the sportsbook line as they were", () => {
    assert.equal(sourceConflict("sportsbook", "mantua"), null);
    assert.equal(sourceConflict("mantua", "sportsbook"), null);
  });
});
