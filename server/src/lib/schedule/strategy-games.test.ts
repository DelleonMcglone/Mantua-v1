import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeMarketId } from "../market-id.ts";
import type { PublicEvent, PublicSlate } from "../sports/public-slate.ts";
import { scheduleStrategyCandidates, scheduleStrategyTicks } from "./strategy-games.ts";

const NOW = 1_797_000_000;
const id = (pe: string, o: number) =>
  computeMarketId({ providerEventId: pe, marketType: "moneyline", outcomeIndex: o });

function event(over: Partial<PublicEvent> & { providerEventId: string }): PublicEvent {
  return {
    startsAt: NOW + 3600,
    status: "scheduled",
    home: { key: "h", name: "Arsenal", abbreviation: "ARS" },
    away: { key: "a", name: "Chelsea", abbreviation: "CHE" },
    ...over,
  };
}
function slate(league: string, events: PublicEvent[], delayed = false): PublicSlate {
  return { league, provider: "canonical", delayed, fetchedAt: NOW * 1000, events };
}

void describe("scheduleStrategyCandidates (D-183)", () => {
  const epl = slate("epl", [event({ providerEventId: "501" })]);
  const nba = slate("nba", [
    event({
      providerEventId: "601",
      home: { key: "bos", name: "Boston Celtics", abbreviation: "BOS" },
      away: { key: "mia", name: "Miami Heat", abbreviation: "MIA" },
    }),
  ]);

  void it("offers each outcome as its own market, a soccer Draw included", () => {
    const all = scheduleStrategyCandidates([epl, nba], undefined, NOW);
    assert.deepEqual(
      all.map((c) => c.label),
      [
        "Arsenal to beat Chelsea",
        "Chelsea to beat Arsenal",
        "Draw: Arsenal v Chelsea",
        "Boston Celtics to beat Miami Heat",
        "Miami Heat to beat Boston Celtics",
      ],
    );
    assert.equal(all[2]?.marketId, id("501", 2));
    assert.equal(all[4]?.marketId, id("601", 1));
    assert.equal(all[3]?.league, "nba");
  });

  void it("matches the team text, and the Draw by its word", () => {
    assert.deepEqual(
      scheduleStrategyCandidates([epl, nba], "celtics", NOW).map((c) => c.marketId),
      [id("601", 0)],
    );
    assert.deepEqual(
      scheduleStrategyCandidates([epl, nba], "draw", NOW).map((c) => c.marketId),
      [id("501", 2)],
    );
  });

  void it("never offers a game that has started", () => {
    const started = slate("epl", [event({ providerEventId: "502", startsAt: NOW - 60 })]);
    assert.deepEqual(scheduleStrategyCandidates([started], undefined, NOW), []);
  });
});

void describe("scheduleStrategyTicks (D-183)", () => {
  void it("prices each outcome from its own pool, never as a complement", () => {
    const ticks = scheduleStrategyTicks(
      [
        slate("epl", [
          event({
            providerEventId: "501",
            status: "in_progress",
            marketPrices: { homeBps: 4500, awayBps: 3000, drawBps: 2600 },
          }),
        ]),
      ],
      NOW,
    );
    assert.deepEqual(
      ticks.map((t) => [t.marketId, t.impliedProbBps, t.frozen, t.resolved]),
      [
        [id("501", 0), 4500, false, false],
        [id("501", 1), 3000, false, false],
        [id("501", 2), 2600, false, false],
      ],
    );
  });

  void it("has no price when the pool was not read, so nothing fires", () => {
    const ticks = scheduleStrategyTicks([slate("nba", [event({ providerEventId: "601" })])], NOW);
    assert.equal(ticks.length, 2);
    assert.ok(ticks.every((t) => t.impliedProbBps === null));
  });

  void it("freezes a final game (its Draw too) and the 12 h backstop; skips a delayed slate", () => {
    const final = scheduleStrategyTicks(
      [slate("epl", [event({ providerEventId: "501", status: "final" })])],
      NOW,
    );
    assert.equal(final.length, 3);
    assert.ok(final.every((t) => t.frozen && t.resolved));
    const late = scheduleStrategyTicks(
      [
        slate("nba", [
          event({ providerEventId: "601", status: "in_progress", startsAt: NOW - 13 * 3600 }),
        ]),
      ],
      NOW,
    );
    assert.ok(late.every((t) => t.frozen && !t.resolved));
    assert.deepEqual(
      scheduleStrategyTicks([slate("nba", [event({ providerEventId: "601" })], true)], NOW),
      [],
    );
  });
});
