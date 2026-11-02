import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { planObservations, type ObservationState } from "./market-observations.ts";
import type { ProviderEvent } from "./provider.ts";

const KICKOFF = Date.parse("2026-11-01T18:00:00Z") / 1000;

function ev(over: Partial<ProviderEvent> = {}): ProviderEvent {
  return {
    providerEventId: "401",
    league: "nfl",
    startsAt: KICKOFF,
    status: "scheduled",
    home: { providerId: "1", key: "nfl:GB", name: "Green Bay Packers", abbreviation: "GB" },
    away: { providerId: "2", key: "nfl:CAR", name: "Carolina Panthers", abbreviation: "CAR" },
    homeWinProbabilityBps: 6164,
    rawOdds: { provider: "DraftKings", homeMoneyline: "-180", awayMoneyline: "+150", spread: -3.5 },
    ...over,
  };
}

const state = (labels: string[], last: number | null): Map<string, ObservationState> =>
  new Map([["401", { labels: new Set(labels), lastHomeImpliedBps: last }]]);

const hoursBefore = (h: number) => (KICKOFF - h * 3600) * 1000;

void describe("planObservations (Task 081)", () => {
  void it("the first observation is 'open', with raw prices and provenance", () => {
    const rows = planObservations([ev()], new Map(), hoursBefore(100));
    assert.equal(rows.length, 1);
    const r = rows[0];
    assert.ok(r);
    assert.equal(r.label, "open");
    assert.equal(r.rawHomeOdds, "-180");
    assert.equal(r.rawAwayOdds, "+150");
    assert.equal(r.oddsType, "moneyline");
    assert.equal(r.sportsbook, "DraftKings");
    assert.equal(r.homeImpliedBps, 6164);
    assert.equal(r.noVigMethod, "proportional");
    assert.equal(r.hoursToKickoff, "100");
    assert.deepEqual(r.provenance, { feed: "espn", home: "GB", away: "CAR" });
  });

  void it("inside 24 h the first observation is 't24', inside 1 h 't1' — each once", () => {
    assert.equal(planObservations([ev()], state(["open"], 6164), hoursBefore(23))[0]?.label, "t24");
    assert.equal(planObservations([ev()], state(["open", "t24"], 6164), hoursBefore(23)).length, 0);
    assert.equal(
      planObservations([ev()], state(["open", "t24"], 6164), hoursBefore(0.9))[0]?.label,
      "t1",
    );
    assert.equal(
      planObservations([ev()], state(["open", "t24", "t1"], 6164), hoursBefore(0.5)).length,
      0,
    );
  });

  void it("'t1' wins over 't24' when both are still missing inside the hour", () => {
    assert.equal(planObservations([ev()], state(["open"], 6164), hoursBefore(0.5))[0]?.label, "t1");
  });

  void it("a changed line between windows is a 'tick'; an unchanged one writes nothing", () => {
    assert.equal(
      planObservations([ev()], state(["open"], 6000), hoursBefore(48))[0]?.label,
      "tick",
    );
    assert.equal(planObservations([ev()], state(["open"], 6164), hoursBefore(48)).length, 0);
  });

  void it("never records after kickoff, for non-scheduled games, or without a line", () => {
    assert.equal(planObservations([ev()], new Map(), hoursBefore(-0.1)).length, 0);
    assert.equal(
      planObservations([ev({ status: "in_progress" })], new Map(), hoursBefore(1)).length,
      0,
    );
    const { homeWinProbabilityBps: _dropped, ...noLine } = ev();
    assert.equal(planObservations([noLine], new Map(), hoursBefore(1)).length, 0);
  });

  void it("a spread-only line is typed 'spread' with no raw moneylines", () => {
    const r = planObservations(
      [
        ev({
          rawOdds: {
            provider: "DraftKings",
            homeMoneyline: null,
            awayMoneyline: null,
            spread: -3.5,
          },
        }),
      ],
      new Map(),
      hoursBefore(10),
    )[0];
    assert.ok(r);
    assert.equal(r.oddsType, "spread");
    assert.equal(r.rawHomeOdds, null);
    assert.equal(r.spread, "-3.5");
  });
});
