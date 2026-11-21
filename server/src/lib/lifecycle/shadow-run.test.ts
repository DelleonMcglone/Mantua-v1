/**
 * Task 010 — the weekly evaluation end to end on synthetic live data: a
 * candidate with a short record is interim and never recommended; a
 * production model far worse than the market over 200 games triggers the
 * automatic-demotion check; a recorded version that is not registered
 * raises its alert (the run-failure alerts are in criteria.test.ts).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StoredForecast, StoredOutcome } from "../calibration/live.ts";
import { command } from "./commands.ts";
import type { LifecycleEvent } from "./events.ts";
import { shadowEvaluation } from "./shadow-run.ts";

const SLOT = "nfl-win-probability";
const SERV = new Set(["prod"]);
const b = { slot: SLOT, actor: "t", reason: "t" };
let ev: LifecycleEvent[] = [];
for (const i of [
  { ...b, kind: "register" as const, model: "prod", version: "1" },
  { ...b, kind: "enter-shadow" as const, model: "prod", version: "1", frozenHash: "h" },
  {
    ...b,
    kind: "promote" as const,
    model: "prod",
    version: "1",
    approval: { by: "o", statement: "s" },
    evidence: "e",
  },
  { ...b, kind: "register" as const, model: "cand", version: "1" },
  { ...b, kind: "enter-shadow" as const, model: "cand", version: "1", frozenHash: "h" },
])
  ev = [...ev, command(ev, i, SERV)];

const games: { id: string; k: number; y: 0 | 1 }[] = Array.from({ length: 220 }, (_, i) => ({
  id: `2026_${String(1 + (i % 18))}_A${String(i)}_B`,
  k: Date.UTC(2026, 8, 10) + i * 3_600_000,
  y: i % 3 === 0 ? 0 : 1,
}));
const f = (
  model: string,
  version: string,
  decision: "report" | "inactives",
  p: (y: 0 | 1) => number,
): StoredForecast[] =>
  games.map((g) => ({
    model,
    modelVersion: version,
    gameId: g.id,
    season: 2026,
    decision,
    pHomeWin: p(g.y),
    kickoffMs: g.k,
    recordedMs: g.k - 3_600_000,
  }));
const outcomes: StoredOutcome[] = games.map((g) => ({
  gameId: g.id,
  kickoffMs: g.k,
  homeWon: g.y,
  closingHomeProb: 0.6,
}));
const market = new Map(games.map((g) => [g.id, g.y ? 0.7 : 0.3]));
const input = (forecasts: StoredForecast[], log = []) => ({
  slot: SLOT,
  events: ev,
  forecasts,
  outcomes,
  ledger: [],
  log,
  market: { report: market, inactives: market },
  close: market,
  vault: [],
  nowMs: Date.UTC(2026, 11, 1),
  opts: { seed: 1, resamples: 200 },
});

describe("shadowEvaluation", () => {
  const bad = (y: 0 | 1) => (y ? 0.2 : 0.8);
  const forecasts = [
    ...f("prod", "1", "inactives", bad),
    ...f("prod", "1", "report", bad),
    ...f("cand", "1", "inactives", () => 0.6),
    ...f("cand", "1", "report", () => 0.6),
  ];

  it("an interim candidate is evaluated at both decision times and not recommended", () => {
    const e = shadowEvaluation(input(forecasts));
    const c = e.candidates.find((x) => x.model === "cand");
    assert.equal(c?.decisions.length, 2);
    assert.equal(c.criteria.interim, true);
    assert.equal(c.criteria.recommend, false);
    assert.equal(c.criteria.promoted, false);
  });

  it("a production model far worse than the market over 200 games triggers demotion", () => {
    const e = shadowEvaluation(input(forecasts));
    assert.ok(e.demotion.every((d) => d.demote && d.n === 200));
    assert.ok(e.alerts.some((a) => a.id === "production-severe" && a.severity === "critical"));
  });

  it("a recorded version that is not registered raises its alert", () => {
    const e = shadowEvaluation(input([...forecasts, ...f("cand", "2", "inactives", () => 0.6)]));
    assert.ok(e.alerts.some((a) => a.id === "unregistered-version" && /cand: 2/.test(a.title)));
  });
});
