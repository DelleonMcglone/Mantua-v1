import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { crossVenue, depthWithin, type CrossVenueInputs } from "./cross-venue.ts";
import { makeBook } from "./book.ts";
import { level } from "./units.ts";
import type { ContractView } from "./market-view.ts";

const L = (p: string, s: string) => {
  const x = level(p, s);
  if (!x) throw new Error("bad");
  return x;
};
const K = 1_795_370_400_000;

void describe("depthWithin (Task 012: depth within 2¢ of mid)", () => {
  void it("sums dollars on both sides within the band, hand-computed", () => {
    // mid 0.41: bids 0.40×5 ($2) and 0.38×10 (out), asks 0.42×3 ($1.26) and 0.43×7 ($3.01)
    const b = makeBook([L("0.40", "5"), L("0.38", "10")], [L("0.42", "3"), L("0.43", "7")]);
    assert.equal(depthWithin(b, 0.41, 0.02), 6.27);
  });
});

const view = (
  over: Partial<ContractView> & { teamKey: string; mappingStatus?: string },
): ContractView => ({
  contract: {
    venue: "polymarket",
    contractId: over.teamKey,
    marketId: "m",
    eventId: "e",
    marketKind: "moneyline",
    outcomeLabel: over.teamKey,
    line: null,
    title: "t",
  },
  mapping: {
    status: over.mappingStatus ?? "mapped",
    canonicalGameId: "g",
    outcome: { kind: "winner", teamKey: over.teamKey },
    flags: ["tie_resolves_half"],
    reasons: [],
  },
  status: "open",
  settlement: null,
  stale: false,
  staleReasons: [],
  top: {
    bestBid: 0.6,
    bestAsk: 0.62,
    mid: 0.61,
    spread: 0.02,
    bidSize: 100,
    askSize: 50,
    venueTs: K - 3_600_000,
    receivedAt: K - 3_599_000,
  },
  lastKnownTop: null,
  lastTrade: null,
  stats: null,
  ...over,
});
const base: CrossVenueInputs = {
  game: { gameId: "g", homeTeamKey: "nfl:BUF", awayTeamKey: "nfl:MIA", kickoffMs: K },
  asOf: K - 3_600_000,
  contracts: [view({ teamKey: "nfl:BUF" })],
  depth: { "nfl:BUF": 120.5 },
  consensus: { pHome: 0.6, asOf: K - 4_000_000, books: 9 },
  synthesis: { pHome: 0.6, recordedAt: K - 3_700_000, decision: "inactives", version: "v" },
  // Consensus 0.6 with the 0.336% historical tie at 50-50: 0.6 − 0.1 × 0.00336 = 0.5997 (Task 013).
  specs: {
    "nfl:BUF": {
      complete: true,
      missing: [],
      consensusPayout: 0.5997,
      equivalence: { classId: "c1", comparableVenues: [], note: "only one venue" },
    },
    "nfl:MIA": {
      complete: true,
      missing: [],
      consensusPayout: 0.4003,
      equivalence: { classId: "c2", comparableVenues: [], note: "only one venue" },
    },
  },
};

void describe("crossVenue — Task 013 contract specs", () => {
  void it("an incomplete spec gives no gap, and the note lists what is missing", () => {
    const v = crossVenue({
      ...base,
      specs: {
        "nfl:BUF": {
          complete: false,
          missing: ["edge.forfeit"],
          consensusPayout: 0.5997,
          equivalence: { classId: null, comparableVenues: [], note: "unresolved" },
        },
      },
    });
    assert.deepEqual(
      [v.venues[0]?.gapVsConsensusPts, v.venues[0]?.note],
      [null, "spec incomplete: edge.forfeit"],
    );
  });
  void it("the away contract's gap is against its own payout, with the sign for the home side", () => {
    const v = crossVenue({ ...base, contracts: [view({ teamKey: "nfl:MIA" })], depth: {} });
    // MIA mid 0.61 vs MIA payout 0.4003: home-side gap = 0.4003 − 0.61 = −20.97 points.
    assert.equal(v.venues[0]?.gapVsConsensusPts, -20.97);
  });
});
