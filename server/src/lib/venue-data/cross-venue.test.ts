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

void describe("crossVenue (Task 012 cross-venue view)", () => {
  void it("pregame: venue price beside consensus and synthesis, gap in points", () => {
    const v = crossVenue(base);
    assert.equal(v.inPlay, false);
    assert.deepEqual(v.venues[0], {
      venue: "polymarket",
      pHome: 0.61,
      homeBid: 0.6,
      homeAsk: 0.62,
      spread: 0.02,
      depth2cUsd: 120.5,
      source: "home_contract",
      stale: false,
      staleReasons: [],
      mappingStatus: "mapped",
      flags: ["tie_resolves_half"],
      venueTs: K - 3_600_000,
      receivedAt: K - 3_599_000,
      consensusPayout: 0.5997,
      specComplete: true,
      equivalence: { classId: "c1", comparableVenues: [], note: "only one venue" },
      gapVsConsensusPts: 1.03,
      note: null,
    });
  });
  void it("only the away contract priced: home is 1 − its mid, bid and ask mirrored", () => {
    const v = crossVenue({ ...base, contracts: [view({ teamKey: "nfl:MIA" })], depth: {} });
    assert.deepEqual(
      [v.venues[0]?.pHome, v.venues[0]?.homeBid, v.venues[0]?.homeAsk, v.venues[0]?.source],
      [0.39, 0.38, 0.4, "away_contract"],
    );
  });
  void it("a contract still in review shows its price but no gap", () => {
    const v = crossVenue({
      ...base,
      contracts: [view({ teamKey: "nfl:BUF", mappingStatus: "review" })],
    });
    assert.equal(v.venues[0]?.gapVsConsensusPts, null);
    assert.equal(v.venues[0]?.note, "mapping awaiting the owner's review");
  });
  void it("in play: the consensus (pre-kickoff only) is not compared", () => {
    const v = crossVenue({ ...base, asOf: K + 60_000 });
    assert.equal(v.inPlay, true);
    assert.equal(v.venues[0]?.gapVsConsensusPts, null);
    assert.equal(v.venues[0]?.note, "in play: not synchronized with the pre-kickoff consensus");
  });
  void it("stale venue: no current price, no gap", () => {
    const v = crossVenue({
      ...base,
      contracts: [
        view({ teamKey: "nfl:BUF", stale: true, staleReasons: ["feed_not_confirmed"], top: null }),
      ],
    });
    assert.deepEqual(
      [v.venues[0]?.pHome, v.venues[0]?.stale, v.venues[0]?.gapVsConsensusPts],
      [null, true, null],
    );
  });
  void it("no venue contract at all: an empty venue list, never an error", () => {
    assert.deepEqual(crossVenue({ ...base, contracts: [] }).venues, []);
  });
});
