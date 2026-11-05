import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "./fixture.ts";
import { COVERAGE_VERSION, coverageReport, type ResolvedGame } from "./coverage.ts";

const day = (d: number, h = 18) =>
  new Date(`2026-11-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00Z`);
const games: ResolvedGame[] = [
  { providerEventId: "g1", startsAt: day(1) },
  { providerEventId: "g2", startsAt: day(1) },
  { providerEventId: "g3", startsAt: day(2) },
  { providerEventId: "g4", startsAt: day(2) },
];

const records = [
  // g1: legacy page view with a book line, shadow t24 + t1, checkpoint t1.
  rec({
    id: "g1-page",
    providerEventId: "g1",
    source: "page",
    eventStartsAt: day(1),
    createdAt: day(1, 10),
  }),
  rec({
    id: "g1-s24",
    providerEventId: "g1",
    source: "shadow_elo",
    checkpoint: "t24",
    eventStartsAt: day(1),
    createdAt: day(1, 0),
  }),
  rec({
    id: "g1-s1",
    providerEventId: "g1",
    source: "shadow_elo",
    checkpoint: "t1",
    eventStartsAt: day(1),
    createdAt: day(1, 17),
  }),
  rec({
    id: "g1-c1",
    providerEventId: "g1",
    source: "checkpoint",
    checkpoint: "t1",
    eventStartsAt: day(1),
    createdAt: day(1, 17),
  }),
  // g2: legacy view without a book line, logged after kickoff (does not count as pregame).
  rec({
    id: "g2-late",
    providerEventId: "g2",
    source: "research",
    referenceBookBps: null,
    afterKickoff: true,
    eventStartsAt: day(1),
    createdAt: day(1, 19),
  }),
  // g3: shadow t24 only, unsettled in the ledger.
  rec({
    id: "g3-s24",
    providerEventId: "g3",
    source: "shadow_elo",
    checkpoint: "t24",
    outcome: null,
    eventStartsAt: day(2),
    createdAt: day(2, 0),
  }),
  // A game that is not resolved (not in `games`): ignored entirely.
  rec({
    id: "g9-page",
    providerEventId: "g9",
    source: "page",
    eventStartsAt: day(9),
    createdAt: day(9, 10),
  }),
];

void describe("coverage — resolved games against the ledger (Task 104, roadmap P0.3/P0.4)", () => {
  void it("counts, per resolved game, which views exist", () => {
    const c = coverageReport(games, records);
    assert.equal(c.version, COVERAGE_VERSION);
    assert.equal(c.resolvedGames, 4);
    assert.equal(c.legacyPregameView, 1, "g1 only; g2's view is post-kickoff");
    assert.equal(c.legacyPregameViewWithBook, 1);
    assert.equal(c.shadowT24, 2, "g1 and g3");
    assert.equal(c.shadowT1, 1);
    assert.equal(c.checkpointT24, 0);
    assert.equal(c.checkpointT1, 1);
    assert.equal(c.scheduledPairs, 1, "g1 has shadow + checkpoint at t1");
    assert.equal(c.settledInLedger, 1, "g1 (g3's row is unsettled, g2's is post-kickoff)");
    assert.equal(c.noForecastAtAll, 1, "g4");
    assert.equal(c.firstGameAt, day(1).toISOString());
    assert.equal(c.lastGameAt, day(2).toISOString());
  });

  void it("is empty, not undefined, with no resolved games", () => {
    const c = coverageReport([], records);
    assert.equal(c.resolvedGames, 0);
    assert.equal(c.legacyPregameView, 0);
    assert.equal(c.firstGameAt, null);
  });
});
