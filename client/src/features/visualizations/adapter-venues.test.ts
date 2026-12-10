/**
 * Task 116 — prediction-market pricing: one team per row, like with like,
 * and a missing price is said to be missing.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { predictionMarketsAdapter } from "./adapter-venues.ts";
import type { Divergence, VenueComparison } from "./visualization-types.ts";

const ctx = { steps: [] };
const game = (over: Record<string, unknown> = {}) => ({
  providerEventId: "401",
  matchup: "Dallas Cowboys at Philadelphia Eagles",
  phase: "pregame",
  favorite: "Philadelphia Eagles",
  bookBps: 6400,
  polymarket: { bps: 6550, live: false, updatedAt: "2026-12-10T01:55:00.000Z" },
  kalshi: { bps: 6300, live: false, updatedAt: null },
  venueGapPoints: 2.5,
  venueComparison: "pregame",
  ...over,
});
const prices = (games: unknown[], over: Record<string, unknown> = {}) => ({
  status: "ok",
  dataCheckedAt: "2026-12-10T02:00:00.000Z",
  venues: ["polymarket", "kalshi"],
  venueNotes: {},
  games,
  ...over,
});
const pricing = (data: unknown) =>
  predictionMarketsAdapter(data, ctx).find(
    (v): v is VenueComparison => v.kind === "venue_comparison",
  );

void describe("predictionMarketsAdapter", () => {
  void it("puts the line and both venues on one row for the same team", () => {
    const [v, gap] = predictionMarketsAdapter(prices([game()]), ctx);
    const row = (v as VenueComparison).rows[0];
    assert.equal(row.outcome, "Philadelphia Eagles");
    assert.deepEqual(
      row.quotes.map((q) => [q.sourceKind, q.bps, q.executable]),
      [
        ["sportsbook", 6400, false],
        ["polymarket", 6550, false],
        ["kalshi", 6300, false],
      ],
    );
    assert.equal(row.sameState, true);
    assert.equal((gap as Divergence).comparison, "Polymarket − Kalshi");
    assert.equal((gap as Divergence).id, "divergence:venues:401");
  });

  void it("tells a venue with no market from one not asked for and one not read", () => {
    const none = pricing(prices([game({ kalshi: null })]))?.rows[0]?.quotes[2];
    assert.equal(none?.bps, null);
    assert.equal(none.note, "no market found");
    const unasked = pricing(prices([game({ kalshi: null })], { venues: ["polymarket"] }));
    assert.deepEqual(
      unasked?.rows[0]?.quotes.map((q) => q.sourceKind),
      ["sportsbook", "polymarket"],
    );
    const failed = pricing(prices([game({ kalshi: null })], { venueNotes: { kalshi: "timeout" } }));
    assert.equal(failed?.rows[0]?.quotes[2]?.note, "unavailable: could not be read");
  });

  void it("never sets the pregame line beside in-play prices", () => {
    const live = game({
      phase: "live",
      polymarket: { bps: 9100, live: true, updatedAt: null },
      kalshi: { bps: 9000, live: true, updatedAt: null },
      venueComparison: "live",
    });
    const row = pricing(prices([live]))?.rows[0];
    assert.deepEqual(
      row?.quotes.map((q) => q.sourceKind),
      ["polymarket", "kalshi"],
    );
    assert.equal(row.sameState, true);
    // One venue already in play, the other not: listed, never on one axis.
    const mixed = game({
      polymarket: { bps: 9100, live: true, updatedAt: null },
      venueComparison: "mixed",
    });
    const out = predictionMarketsAdapter(prices([mixed]), ctx);
    assert.equal((out[0] as VenueComparison).rows[0]?.sameState, false);
    assert.equal(out.length, 1);
  });

  void it("drops finished games, lists upcoming ones first and says when it truncates", () => {
    const games = [
      game({ providerEventId: "done", phase: "final" }),
      game({ providerEventId: "live", phase: "live" }),
      ...Array.from({ length: 9 }, (_, n) => game({ providerEventId: `g${String(n)}` })),
    ];
    const v = pricing(prices(games));
    assert.equal(v?.rows.length, 8);
    assert.equal(
      v.rows.every((r) => r.phase === "pregame"),
      true,
    );
    assert.match(v.notes.at(-1) ?? "", /8 of 10 games, upcoming first/);
  });

  void it("gives different games different chart ids", () => {
    const a = pricing(prices([game({ providerEventId: "a" })]));
    const b = pricing(prices([game({ providerEventId: "b" })]));
    assert.notEqual(a?.id, b?.id);
  });

  void it("draws nothing for a row with no price at all, or a failed read", () => {
    const empty = game({ bookBps: null, polymarket: null, kalshi: null, venueGapPoints: null });
    assert.deepEqual(predictionMarketsAdapter(prices([empty]), ctx), []);
    assert.deepEqual(predictionMarketsAdapter({ status: "unknown_league" }, ctx), []);
  });
});
