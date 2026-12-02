/**
 * Task 010 — the shadow statistics on aligned rows: paired differences on
 * the games both sides forecast, coverage of production's games, closing
 * line value toward the candidate, a full season by kickoff dates, and
 * ledger alignment that pairs shadow Elo with production's view at the
 * same checkpoint in home-win terms.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alignLedger, type AlignedRow } from "./aligned.ts";
import { clv, coverage, fullSeason, pairedLoss } from "./shadow-stats.ts";
import type { ScoredRecord } from "../forecast/scoring.ts";

const o = { seed: 1, resamples: 200 };
const row = (i: number, over: Partial<AlignedRow> = {}): AlignedRow => ({
  gameId: `g${String(i)}`,
  kickoffMs: Date.UTC(2026, 8, 10 + i),
  y: 1,
  cand: 0.7,
  prod: 0.6,
  market: 0.65,
  close: 0.68,
  ...over,
});

describe("shadow statistics", () => {
  it("pairs only games where both sides and the outcome exist", () => {
    const rows = [row(1), row(2, { prod: null }), row(3, { y: null })];
    const d = pairedLoss(rows, "cand", "prod", o);
    assert.equal(d?.n, 1);
    assert.ok(d.mean < 0, "0.7 on a home win beats 0.6");
  });

  it("coverage is the share of production's games the candidate forecast", () => {
    assert.equal(coverage([row(1), row(2, { cand: null }), row(3, { prod: null })]), 0.5);
  });

  it("closing line value is positive when the line moved toward the candidate", () => {
    assert.ok((clv([row(1), row(2)], o)?.mean ?? 0) > 0);
  });

  it("a full season needs a September game and a February game of one season", () => {
    assert.equal(fullSeason([row(1)]), false);
    assert.equal(fullSeason([row(1), row(2, { kickoffMs: Date.UTC(2027, 1, 7) })]), true);
  });
});

describe("alignLedger", () => {
  const rec = (over: Partial<ScoredRecord>): ScoredRecord => ({
    id: "x",
    sessionId: null,
    marketId: null,
    providerEventId: "e1",
    league: "nfl",
    eventStartsAt: new Date(Date.UTC(2026, 10, 22)),
    createdAt: new Date(Date.UTC(2026, 10, 22, 0, 0)),
    outcomeIndex: 1,
    agentBps: 4000,
    referenceBookBps: 4500,
    referencePoolBps: null,
    closingBps: 4400,
    closingCapturedAfterKickoff: false,
    liquidityUsdc: null,
    confidence: null,
    source: "shadow_elo",
    action: "shadow",
    modelVersion: "v1",
    afterKickoff: false,
    checkpoint: "t1",
    outcome: 0,
    voided: false,
    ...over,
  });

  it("pairs shadow Elo with production's view at the same checkpoint, in home-win terms", () => {
    const rows = alignLedger([rec({}), rec({ source: "checkpoint", agentBps: 3000 })], "v1", "t1");
    assert.equal(rows.length, 1);
    assert.ok(Math.abs((rows[0].cand ?? 0) - 0.6) < 1e-12);
    assert.ok(Math.abs((rows[0].prod ?? 0) - 0.7) < 1e-12);
    assert.equal(rows[0].y, 1, "the away side lost, so home won");
  });
});
