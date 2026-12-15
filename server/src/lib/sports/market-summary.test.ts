import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SportsToolsDb } from "./agent-sports-tools.ts";
import {
  compareMarkets,
  moveOverWindow,
  rationaleFrom,
  ratingFor,
  scheduleSummaryRow,
  type ScheduleSummaryGame,
} from "./market-summary.ts";

void describe("ratingFor", () => {
  void it("maps the analysis to the four card ratings", () => {
    assert.equal(
      ratingFor({ suggested: "consider_buy_yes", priceBps: 5500, liquidityUsdc: 200 }),
      "Lean YES",
    );
    assert.equal(
      ratingFor({ suggested: "consider_fade", priceBps: 5500, liquidityUsdc: 200 }),
      "Lean NO",
    );
    assert.equal(ratingFor({ suggested: "hold", priceBps: 5500, liquidityUsdc: 200 }), "Fair");
  });
  void it("calls a shallow market Thin whatever the edge says", () => {
    assert.equal(
      ratingFor({ suggested: "consider_buy_yes", priceBps: 5500, liquidityUsdc: 4 }),
      "Thin",
    );
  });
  void it("has no rating without a price", () => {
    assert.equal(
      ratingFor({ suggested: "consider_buy_yes", priceBps: null, liquidityUsdc: null }),
      "No price",
    );
  });
});

void describe("moveOverWindow", () => {
  const now = new Date("2026-10-03T18:00:00Z");
  const at = (h: number, p: string) => ({
    impliedProbability: p,
    capturedAt: new Date(now.getTime() - h * 3_600_000),
  });
  void it("is the latest price minus the oldest capture inside the window, in points", () => {
    assert.equal(moveOverWindow([at(1, "0.58"), at(20, "0.52"), at(30, "0.40")], now), 6);
  });
  void it("is null with fewer than two captures in the window", () => {
    assert.equal(moveOverWindow([at(1, "0.58"), at(30, "0.40")], now), null);
    assert.equal(moveOverWindow([], now), null);
  });
});

void describe("rationaleFrom", () => {
  void it("takes the top evidence line and keeps it to one card line", () => {
    assert.equal(rationaleFrom([{ factor: "record", detail: "7-3 vs 4-6" }]), "record: 7-3 vs 4-6");
    assert.equal(rationaleFrom([]), "No evidence beyond the price.");
    const long = rationaleFrom([{ factor: "form", detail: "x".repeat(200) }]);
    assert.ok(long.length <= 110);
    assert.ok(long.endsWith("…"));
  });
});

void describe("D-183: other leagues on the Summary card", () => {
  const now = new Date("2026-12-15T18:00:00Z");
  const celtics: ScheduleSummaryGame = {
    league: "nba",
    providerEventId: "401800001",
    homeTeam: "Boston Celtics",
    awayTeam: "Miami Heat",
    startsAt: new Date("2026-12-16T00:30:00Z"),
    status: "scheduled",
  };
  const arsenal: ScheduleSummaryGame = {
    league: "epl",
    providerEventId: "401800002",
    homeTeam: "Arsenal",
    awayTeam: "Chelsea",
    startsAt: new Date("2026-12-16T20:00:00Z"),
    status: "scheduled",
  };
  const book = { probabilityBps: 6120, name: "DraftKings" };

  void it("never rates another league's side as a lean: Market only, Thin or No price", () => {
    const priced = scheduleSummaryRow(
      celtics,
      0,
      {
        status: "ok",
        team: "Boston Celtics",
        market: { marketId: "m1", impliedProbabilityBps: 6000, liquidityUsdc: 400 },
        book,
      },
      1.5,
    );
    assert.equal(priced.rating, "Market only");
    assert.equal(priced.priceBps, 6000);
    assert.equal(priced.confidence, "none");
    assert.equal(
      priced.rationale,
      "Sportsbook (DraftKings): 61.2% for Boston Celtics. Mantua has no model for this league.",
    );
    const shallow = scheduleSummaryRow(
      celtics,
      0,
      {
        status: "ok",
        market: { marketId: "m1", impliedProbabilityBps: 6000, liquidityUsdc: 3 },
        book: null,
      },
      null,
    );
    assert.equal(shallow.rating, "Thin");
    assert.equal(shallow.rationale, "No sportsbook line yet. Mantua has no model for this league.");
    // No market: the sportsbook's line stays in the rationale, never in the price column.
    const none = scheduleSummaryRow(arsenal, 1, { status: "ok", market: null, book }, null);
    assert.equal(none.priceBps, null);
    assert.equal(none.rating, "No price");
    assert.equal(none.team, "Chelsea");
  });

  const nflOnly = {
    listLeagues: () => Promise.resolve([{ id: "L-nfl", slug: "nfl", name: "NFL" }]),
    listEventsForLeague: () => Promise.resolve([]),
    listMarketPrices: () => Promise.resolve([]),
  } as unknown as SportsToolsDb;
  const deps = (asked: ("all" | readonly string[])[]) => ({
    scheduleGames: (leagues: "all" | readonly string[]) => {
      asked.push(leagues);
      const all = [arsenal, celtics];
      return Promise.resolve(
        leagues === "all" ? all : all.filter((g) => leagues.includes(g.league)),
      );
    },
    scheduleRead: (providerEventId: string, outcomeIndex: 0 | 1) =>
      Promise.resolve({
        status: "ok",
        team:
          providerEventId === celtics.providerEventId
            ? "Boston Celtics"
            : outcomeIndex === 0
              ? "Arsenal"
              : "Chelsea",
        market: null,
        book,
      }),
  });

  void it("reads a named league's next games", async () => {
    const asked: ("all" | readonly string[])[] = [];
    const out = await compareMarkets(nflOnly, { league: "NBA" }, now, undefined, deps(asked));
    assert.deepEqual(asked, [["nba"]]);
    const rows = out["rows"] as { game: string }[];
    assert.deepEqual(
      rows.map((r) => r.game),
      ["Miami Heat at Boston Celtics"],
    );
    assert.equal(out["league"], "nba");
  });

  void it("looks for named teams outside the NFL, side by name", async () => {
    const asked: ("all" | readonly string[])[] = [];
    const out = await compareMarkets(nflOnly, { teams: ["Chelsea"] }, now, undefined, deps(asked));
    assert.deepEqual(asked, ["all"]);
    const rows = out["rows"] as { team: string; rating: string }[];
    assert.deepEqual(rows, [rows[0]]);
    assert.equal(rows[0]?.team, "Chelsea");
    assert.equal(rows[0]?.rating, "No price");
  });

  void it("keeps the NFL default: no league and no teams reads no other league", async () => {
    const asked: ("all" | readonly string[])[] = [];
    const out = await compareMarkets(nflOnly, {}, now, undefined, deps(asked));
    assert.deepEqual(asked, []);
    assert.deepEqual(out["rows"], []);
  });
});
