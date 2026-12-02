import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildVenueRow, planVenueCandidates, type VenueState } from "./polymarket-plan.ts";
import type { VenueQuote } from "./polymarket-gamma.ts";
import { at, ev } from "./polymarket-fixture.ts";

const none: VenueState = { recorded: new Map() };
const state = (labels: ("t24" | "t1")[]): VenueState => ({
  recorded: new Map([["401", new Set(labels)]]),
});

const quote: VenueQuote = {
  conditionId: "0xc",
  homeIndex: 0,
  homePriceBps: 7150,
  awayPriceBps: 2850,
  homeTokenId: "tok",
  quoteType: "outcome_price",
  raw: {
    outcomes: ["Ravens", "Jaguars"],
    outcomePrices: ["0.715", "0.285"],
    bestBid: null,
    bestAsk: null,
  },
};

void describe("planVenueCandidates (Task 100)", () => {
  void it("wants t24 inside 24 h and t1 inside 1 h, each once, with the venue slug", () => {
    const c24 = planVenueCandidates([ev()], none, at(23.25));
    assert.equal(c24.length, 1);
    assert.equal(c24[0]?.label, "t24");
    assert.equal(c24[0]?.slug, "nfl-jax-bal-2026-11-06");
    assert.equal(c24[0]?.hoursToKickoff, 23.25);
    assert.equal(planVenueCandidates([ev()], state(["t24"]), at(23)).length, 0);
    assert.equal(planVenueCandidates([ev()], state(["t24"]), at(0.5))[0]?.label, "t1");
    assert.equal(planVenueCandidates([ev()], state(["t24", "t1"]), at(0.5)).length, 0);
  });

  void it("nothing outside the windows, after kickoff, for other leagues or non-scheduled games", () => {
    assert.equal(planVenueCandidates([ev()], none, at(30)).length, 0);
    assert.equal(planVenueCandidates([ev()], none, at(-0.1)).length, 0);
    assert.equal(planVenueCandidates([ev({ league: "wnba" })], none, at(2)).length, 0);
    assert.equal(planVenueCandidates([ev({ status: "in_progress" })], none, at(2)).length, 0);
  });
});

void describe("buildVenueRow", () => {
  void it("carries the venue ids, both prices, the label, the terms date and provenance", () => {
    const [c] = planVenueCandidates([ev()], none, at(0.75));
    assert.ok(c);
    const row = buildVenueRow(c, quote, at(0.75));
    assert.equal(row.venue, "polymarket");
    assert.equal(row.venueEventId, "nfl-jax-bal-2026-11-06");
    assert.equal(row.venueMarketId, "0xc");
    assert.equal(row.homePriceBps, 7150);
    assert.equal(row.awayPriceBps, 2850);
    assert.equal(row.label, "t1");
    assert.equal(row.hoursToKickoff, "0.75");
    assert.equal(row.termsEffectiveDate, "2026-08-11");
    assert.equal(row.quarantinedAt, null);
    assert.deepEqual(row.provenance, {
      home: "BAL",
      away: "JAC",
      homeIndex: 0,
      homeTokenId: "tok",
      feedLineHomeBps: 7000,
      venue: quote.raw,
    });
  });
});
