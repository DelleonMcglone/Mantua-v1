/**
 * Task 115 — Mantua's own season record against the reference price, by
 * team and by favourite band, one view per game.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { trackRecord, type TrackGame } from "./track-record.ts";
import type { ScoredRecord } from "../forecast/scoring.ts";

const KICK = new Date("2026-11-01T18:00:00Z");
const rec = (over: Partial<ScoredRecord>): ScoredRecord => ({
  id: "r",
  sessionId: "s",
  marketId: "m",
  providerEventId: "e1",
  league: "nfl",
  eventStartsAt: KICK,
  createdAt: new Date(KICK.getTime() - 3_600_000),
  outcomeIndex: 0,
  agentBps: 6000,
  referenceBookBps: 5000,
  referencePoolBps: null,
  closingBps: null,
  closingCapturedAfterKickoff: false,
  liquidityUsdc: null,
  confidence: null,
  source: "chat",
  action: "no_trade",
  modelVersion: "v",
  afterKickoff: false,
  checkpoint: null,
  outcome: 1,
  voided: false,
  ...over,
});
const teams: Record<string, TrackGame> = {
  e1: { gameId: "e1", homeKey: "nfl:KC", awayKey: "nfl:DEN" },
  twin: { gameId: "e1", homeKey: "nfl:KC", awayKey: "nfl:DEN" },
  e2: { gameId: "e2", homeKey: "nfl:BUF", awayKey: "nfl:KC" },
};
const lookup = (id: string) => teams[id] ?? null;

void describe("trackRecord", () => {
  void it("keeps the latest scoreable view per game, twins included, from the home side", () => {
    const r = trackRecord(
      [
        rec({ id: "old", createdAt: new Date(KICK.getTime() - 7_200_000), agentBps: 9000 }),
        rec({ id: "new" }),
        rec({
          id: "twin",
          providerEventId: "twin",
          createdAt: new Date(KICK.getTime() - 9_000_000),
        }),
        rec({ id: "late", afterKickoff: true, createdAt: KICK }),
        rec({ id: "open", providerEventId: "e2", outcome: null }),
        rec({ id: "other", providerEventId: "nfl-unknown" }),
      ],
      lookup,
    );
    assert.equal(r.overall.games, 1);
    // Agent 60% vs reference 50%, home won: 0.16 vs 0.25.
    assert.equal(r.overall.agentBrier, 0.16);
    assert.equal(r.overall.referenceBrier, 0.25);
  });

  void it("turns an away-side view to the home side and scores both teams", () => {
    const r = trackRecord(
      [
        rec({
          providerEventId: "e2",
          outcomeIndex: 1,
          agentBps: 7000,
          referenceBookBps: 6000,
          outcome: 0,
        }),
      ],
      lookup,
    );
    const kc = r.byTeam.find((t) => t.teamKey === "nfl:KC");
    const buf = r.byTeam.find((t) => t.teamKey === "nfl:BUF");
    assert.ok(kc && buf);
    assert.equal(kc.games, 1);
    assert.equal(buf.games, 1);
    // KC (away) given 70% lost: agent (0.7)² = 0.49, reference 0.36.
    assert.equal(kc.agentBrier, 0.49);
    assert.equal(kc.label, "too few to judge");
  });

  void it("bands games by the reference favourite's price", () => {
    const r = trackRecord([rec({ agentBps: 6000, referenceBookBps: 7200, outcome: 1 })], lookup);
    const band = r.byBand.find((b) => b.band === "70–80%");
    assert.deepEqual(band, {
      band: "70–80%",
      games: 1,
      agentMean: 0.6,
      referenceMean: 0.72,
      winRate: 1,
    });
  });

  void it("labels a large consistent gap once there are enough games", () => {
    const many = Array.from({ length: 12 }, (_, n) =>
      rec({
        id: `r${String(n)}`,
        providerEventId: `g${String(n)}`,
        eventStartsAt: new Date(KICK.getTime() + n * 604_800_000),
        agentBps: 9000,
        outcome: 0,
      }),
    );
    const r = trackRecord(many, (id) => ({ gameId: id, homeKey: "nfl:KC", awayKey: "nfl:DEN" }));
    assert.equal(r.overall.games, 12);
    assert.equal(r.overall.label, "agent worse");
  });

  void it("never scores a shadow-model or checkpoint row as the agent's view", () => {
    const r = trackRecord(
      [
        rec({ id: "agent", agentBps: 6500 }),
        rec({ id: "shadow", source: "shadow_elo", agentBps: 2000, createdAt: KICK }),
        rec({ id: "chk", source: "checkpoint", agentBps: 1000, createdAt: KICK }),
      ],
      lookup,
    );
    assert.equal(r.overall.games, 1);
    // 0.35² = 0.1225 (0.122 at three places), not the shadow row's 0.8² = 0.64.
    assert.equal(r.overall.agentBrier, 0.122);
  });
});
