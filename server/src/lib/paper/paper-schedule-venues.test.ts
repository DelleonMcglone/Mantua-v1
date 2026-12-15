/**
 * Paper trading off the NFL with no Mantua market (D-183): Polymarket and
 * Kalshi price a schedule league's game, in play too, the Draw included.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { quotePaperTrade } = await import("./paper-quote.ts");
const { moneylineReference, validateExternalMatch, venueCandidate } =
  await import("./paper-external.ts");
const { readPaperVenues } = await import("./paper-store.ts");
type Deps = import("./paper-quote.ts").PaperQuoteDeps;
type EventRead = import("./paper-quote.ts").PaperEventRead;
type VenueGame = import("../sports/prediction-markets.ts").VenueGame;
type Read = import("./paper-external.ts").PaperVenueRead;
type RawVenueGame = import("../schedule/venue-games.ts").RawVenueGame;

const KICKOFF = Date.parse("2026-12-26T15:00:00Z");
/** Half an hour into the game. */
const NOW = KICKOFF + 30 * 60e3;

const epl = (over: Partial<EventRead> = {}): EventRead => ({
  providerEventId: "740100",
  league: "epl",
  status: "in_progress",
  startsAt: new Date(KICKOFF),
  homeTeam: "Liverpool",
  awayTeam: "Everton",
  homeWinProbabilityBps: null,
  marketIds: { 0: null, 1: null, 2: null },
  threeWay: true,
  // In play the stored pregame line is no reference.
  lineBps: { 0: null, 1: null, 2: null },
  ...over,
});

const game = (venue: "polymarket" | "kalshi", over: Partial<VenueGame> = {}): VenueGame => ({
  venue,
  id: venue === "polymarket" ? "epl-liv-eve-2026-12-26" : "KXEPLGAME-26DEC26EVELIV",
  title: "Liverpool v Everton",
  url: `https://${venue}.com/x`,
  gameStartUtc: venue === "polymarket" ? new Date(KICKOFF).toISOString() : null,
  gameDateEastern: venue === "kalshi" ? "2026-12-26" : null,
  homeLabel: venue === "polymarket" ? "Liverpool FC" : "Liverpool",
  awayLabel: venue === "polymarket" ? "Everton FC" : "Everton",
  homeBps: 5500,
  awayBps: 2000,
  homeBidBps: 5450,
  homeAskBps: 5550,
  awayBidBps: 1950,
  awayAskBps: 2050,
  drawBps: 2500,
  drawBidBps: 2450,
  drawAskBps: 2550,
  bookSide: "both",
  liquidityUsd: venue === "polymarket" ? 30_000 : null,
  volumeUsd: 100_000,
  updatedAt: null,
  live: true,
  acceptingOrders: true,
  spread: null,
  total: null,
  ...over,
});

const read = (over: Partial<Read> = {}): Read => ({
  polymarket: game("polymarket"),
  kalshi: game("kalshi"),
  listed: { polymarket: true, kalshi: true },
  notes: {},
  readAtMs: NOW - 5_000,
  ...over,
});

function deps(over: Partial<Deps> = {}): Deps {
  return {
    event: () => Promise.resolve(epl()),
    pool: () => Promise.resolve(null),
    poolQuote: () => Promise.reject(new Error("not expected")),
    venues: () => Promise.resolve(read()),
    now: () => NOW,
    ...over,
  };
}

/** The refusal's reason, read before an assertion narrows the type. */
const reasonOf = (t: { ok: boolean; reason?: string }): string => t.reason ?? "";

const BUY = { providerEventId: "740100", direction: "buy", amount: 20 } as const;

void describe("paper trading in play off the NFL (D-183)", () => {
  void it("fills the Draw of a soccer game in play at the better venue's own Draw ask", async () => {
    const q = await quotePaperTrade(
      deps({
        venues: () =>
          Promise.resolve(read({ kalshi: game("kalshi", { drawBidBps: 2350, drawAskBps: 2400 }) })),
      }),
      { ...BUY, outcomeIndex: 2 },
    );
    assert.equal(q.tradable.ok, true);
    assert.equal(q.fillSource, "venue");
    assert.equal(q.marketSource, "kalshi");
    assert.equal(q.matchConfidence, "teams_and_date");
    assert.equal(q.referencePriceBps, 2375, "the Draw's own mid");
    assert.equal(q.outcomeLabel, "Draw");
    assert.deepEqual(
      q.comparableMarkets.map((m) => [m.source, m.status, m.yesAskBps]),
      [
        ["polymarket", "available", 2550],
        ["kalshi", "selected", 2400],
      ],
    );
  });

  void it("fills a team in play, matched by Polymarket's own club name and start time", async () => {
    const q = await quotePaperTrade(
      deps({ venues: () => Promise.resolve(read({ kalshi: null })) }),
      {
        ...BUY,
        outcomeIndex: 0,
      },
    );
    assert.equal(q.tradable.ok, true);
    assert.equal(q.marketSource, "polymarket");
    assert.equal(q.matchConfidence, "teams_and_kickoff");
    assert.equal(q.externalMarketId, "epl-liv-eve-2026-12-26");
  });

  void it("still refuses a game in play when neither venue has a usable market", async () => {
    const q = await quotePaperTrade(
      deps({
        venues: () =>
          Promise.resolve(
            read({ polymarket: null, kalshi: game("kalshi", { acceptingOrders: false }) }),
          ),
      }),
      { ...BUY, outcomeIndex: 1 },
    );
    const why = reasonOf(q.tradable);
    assert.equal(q.tradable.ok, false);
    assert.match(why, /no usable market on Polymarket or Kalshi/);
    assert.match(why, /Kalshi is not taking orders/);
  });

  void it("never offers a Draw on a two-way game", async () => {
    const q = await quotePaperTrade(
      deps({ event: () => Promise.resolve(epl({ league: "nba", threeWay: false })) }),
      { ...BUY, outcomeIndex: 2 },
    );
    const why = reasonOf(q.tradable);
    assert.equal(q.tradable.ok, false);
    assert.match(why, /no Draw market/);
  });

  void it("says so when a venue game carries no Draw market", () => {
    const twoWay = game("polymarket");
    delete twoWay.drawBps;
    delete twoWay.drawBidBps;
    delete twoWay.drawAskBps;
    const c = venueCandidate(epl(), "polymarket", read({ polymarket: twoWay }), {
      outcomeIndex: 2,
      direction: "buy",
      amount: 20,
      nowMs: NOW,
    });
    const why = c.status === "ok" ? "" : c.reason;
    assert.equal(c.status, "no_market");
    assert.match(why, /No Draw market on Polymarket/);
  });
});

void describe("matching a schedule game's outside market", () => {
  const ctx = { nowMs: NOW, readAtMs: NOW - 5_000 };

  void it("accepts the league's own settlement rule and refuses the NFL's", () => {
    assert.deepEqual(
      validateExternalMatch(epl(), moneylineReference(game("polymarket"), "epl"), ctx),
      {
        ok: true,
        confidence: "teams_and_kickoff",
      },
    );
    const nflRule = validateExternalMatch(epl(), moneylineReference(game("polymarket")), ctx);
    assert.equal(nflRule.ok ? "" : nflRule.code, "settlement");
  });

  void it("refuses other teams, a name that fits only in the middle, and another time or date", () => {
    const check = (g: VenueGame) => {
      const r = validateExternalMatch(epl(), moneylineReference(g, "epl"), ctx);
      return r.ok ? "ok" : r.code;
    };
    assert.equal(check(game("polymarket", { awayLabel: "Arsenal" })), "teams");
    assert.equal(
      check(game("polymarket", { gameStartUtc: new Date(KICKOFF + 4 * 3600e3).toISOString() })),
      "kickoff",
    );
    assert.equal(check(game("kalshi", { gameDateEastern: "2026-12-27" })), "kickoff");
    assert.equal(check(game("polymarket", { live: false })), "game_state");
  });
});

void describe("readPaperVenues off the NFL", () => {
  const raw = (venue: "polymarket" | "kalshi"): RawVenueGame => ({
    venue,
    id: `${venue}-1`,
    title: "Everton v Liverpool",
    url: "https://x",
    startUtc: venue === "polymarket" ? new Date(KICKOFF).toISOString() : null,
    dateEastern: venue === "kalshi" ? "2026-12-26" : null,
    // Listed away first: the matcher sets home and away by the names.
    teams: [
      { label: "Everton", bps: 2000, bidBps: 1950, askBps: 2050 },
      { label: "Liverpool", bps: 5500, bidBps: 5450, askBps: 5550 },
    ],
    draw: { label: "Draw", bps: 2500, bidBps: 2450, askBps: 2550 },
    liquidityUsd: null,
    volumeUsd: null,
    updatedAt: null,
    live: true,
    acceptingOrders: true,
  });

  void it("reads the league's own venue lists and matches the game on both", async () => {
    const seen: string[] = [];
    const r = await readPaperVenues(
      epl(),
      () => Promise.reject(new Error("the NFL reader is not used off the NFL")),
      (league) => {
        seen.push(league);
        return Promise.resolve({
          polymarket: [raw("polymarket")],
          kalshi: null,
          notes: { kalshi: "Kalshi API responded 503" },
          readAtMs: NOW - 1_000,
        });
      },
    );
    assert.deepEqual(seen, ["epl"]);
    assert.ok(r);
    const pm = r.polymarket;
    assert.ok(pm);
    assert.equal(pm.homeLabel, "Liverpool");
    assert.equal(pm.drawAskBps, 2550);
    assert.equal(r.kalshi, null);
    assert.deepEqual(r.listed, { polymarket: true, kalshi: false });
    assert.equal(r.readAtMs, NOW - 1_000);
  });

  void it("is null for a league no reader covers", async () => {
    const none = () => Promise.reject(new Error("not expected"));
    assert.equal(await readPaperVenues(epl({ league: "cricket" }), none, none), null);
    assert.equal(await readPaperVenues(epl({ league: null }), none, none), null);
  });
});
