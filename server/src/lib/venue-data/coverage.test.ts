import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { coverageReport, type CoverageInputs } from "./coverage.ts";

const D = Date.parse("2026-11-22T00:00:00Z");
const M = 60_000;
const inputs: CoverageInputs = {
  venue: "polymarket",
  day: { from: D, to: D + 1440 * M },
  games: [
    { gameId: "g1", homeTeamKey: "nfl:BUF", awayTeamKey: "nfl:MIA", kickoffMs: D + 18 * 60 * M },
    { gameId: "g2", homeTeamKey: "nfl:NYG", awayTeamKey: "nfl:JAC", kickoffMs: D + 21 * 60 * M },
    { gameId: "g3", homeTeamKey: "nfl:KC", awayTeamKey: "nfl:LV", kickoffMs: D + 25 * 60 * M },
  ],
  mappings: [
    {
      venue: "polymarket",
      contractId: "a",
      marketId: "m1",
      canonicalGameId: "g1",
      status: "mapped",
      marketKind: "moneyline",
    },
    {
      venue: "polymarket",
      contractId: "b",
      marketId: "m1",
      canonicalGameId: "g1",
      status: "review",
      marketKind: "moneyline",
    },
    {
      venue: "polymarket",
      contractId: "c",
      marketId: "m2",
      canonicalGameId: "g2",
      status: "review",
      marketKind: "moneyline",
    },
  ],
  tops: [
    { contractId: "a", bestBid: 0.4, bestAsk: 0.42, receivedAt: D + M },
    { contractId: "a", bestBid: 0.4, bestAsk: 0.44, receivedAt: D + 2 * M },
    { contractId: "b", bestBid: 0.57, bestAsk: 0.6, receivedAt: D + M },
    { contractId: "c", bestBid: 0.5, bestAsk: 0.49, receivedAt: D + M },
  ],
  trades: [],
  depths: [100, 300],
  heartbeats: [
    { at: D + M, connected: true },
    { at: D + 2 * M, connected: true },
    { at: D + 3 * M, connected: false },
    { at: D + 4 * M, connected: true },
  ],
  incidents: [{ kind: "stale" }, { kind: "stale" }, { kind: "resync" }, { kind: "disconnected" }],
};

void describe("coverageReport (Task 012 daily coverage)", () => {
  const r = coverageReport(inputs);
  void it("counts games per venue: mapped, queued only, and with no contract", () => {
    assert.equal(r.games, 3);
    const v = r.venues[0];
    assert.ok(v);
    assert.deepEqual([v.mappedGames, v.queuedOnlyGames], [1, 1]);
    assert.deepEqual(r.gamesWithoutContract, ["g3"]);
  });
  void it("average spread over two-sided, uncrossed tops; average depth within 2¢", () => {
    const v = r.venues[0];
    assert.ok(v);
    assert.equal(v.avgSpread, 0.03);
    assert.equal(v.avgDepth2cUsd, 200);
  });
  void it("feed minutes, connected share, incidents", () => {
    const v = r.venues[0];
    assert.ok(v);
    assert.deepEqual([v.runningMinutes, v.connectedMinutes, v.connectedPctOfRunning], [4, 3, 75]);
    assert.deepEqual([v.staleIncidents, v.resyncs, v.disconnects], [2, 1, 1]);
  });
  void it("quality flags counted from the day's tops, with the pair-sum check per market", () => {
    assert.deepEqual(r.venues[0].quality, {
      crossed_book: 1,
      extreme_spread: 0,
      empty_book: 0,
      one_sided_book: 0,
      out_of_range: 0,
      jump_without_trade: 0,
      pair_sum_off: 0,
    });
  });
  void it("no feed at all: zeros and nulls, never an error", () => {
    const empty = coverageReport({
      ...inputs,
      mappings: [],
      tops: [],
      depths: [],
      heartbeats: [],
      incidents: [],
    });
    assert.deepEqual(empty.venues, []);
    assert.equal(empty.gamesWithoutContract.length, 3);
  });
});
