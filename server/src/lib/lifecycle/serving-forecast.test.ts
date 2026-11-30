/**
 * Serving a batch-computed production model: when a stored row counts as
 * the model's current forecast, when the batch job must refresh, and the
 * rows a refresh writes.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SportsAnalysis } from "../agent/sports-intelligence.ts";
import { NO_BREAKDOWN, NO_SIGNAL_HOLD, servedAnalysis } from "./served-analysis.ts";
import {
  currentForecast,
  modeAt,
  planServing,
  refreshReason,
  REFRESH_AFTER_MS,
  SERVING_HORIZON_MS,
  SERVING_MAX_AGE_MS,
  STORE_SERVED,
  upcoming,
  type ServingRow,
} from "./serving-forecast.ts";
import { SERVABLE } from "./store.ts";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-11-29T18:00:00Z");
const KICK = NOW + 30 * HOUR;
const row = (over: Partial<ServingRow> = {}): ServingRow => ({
  model: "v_adjustments",
  modelVersion: "task-004+0f45c5191a20",
  gameId: "2026_13_CAR_TB",
  providerEventId: "401873094",
  decision: "report",
  pHomeWin: 0.6432,
  kickoffMs: KICK,
  computedMs: NOW - 2 * HOUR,
  ...over,
});
const GAME = { status: "scheduled", kickoffMs: KICK };
const reason = (r: ReturnType<typeof currentForecast>): string =>
  r.homeBps === null ? r.reason : "served";

void describe("the stored forecast a serving read accepts", () => {
  void it("a fresh row for the same kickoff is the model's number", () => {
    assert.deepEqual(currentForecast(row(), GAME, NOW), {
      homeBps: 6432,
      decision: "report",
      computedAt: new Date(NOW - 2 * HOUR).toISOString(),
    });
  });

  void it("nothing is served without a row, once the game starts, or for a game that is not scheduled", () => {
    assert.match(reason(currentForecast(null, GAME, NOW)), /no forecast for this game yet/);
    assert.match(reason(currentForecast(row(), GAME, KICK)), /only before kickoff/);
    assert.match(
      reason(currentForecast(row(), { status: "in_progress", kickoffMs: KICK }, NOW)),
      /only before kickoff/,
    );
  });

  void it("a stale row, a moved game or a value that is not a probability is refused", () => {
    assert.match(
      reason(currentForecast(row({ computedMs: NOW - SERVING_MAX_AGE_MS - 1 }), GAME, NOW)),
      /more than 36 hours old/,
    );
    assert.equal(
      reason(currentForecast(row({ computedMs: NOW - SERVING_MAX_AGE_MS }), GAME, NOW)),
      "served",
    );
    assert.match(
      reason(currentForecast(row({ kickoffMs: KICK + 3 * HOUR }), GAME, NOW)),
      /different kickoff time/,
    );
    for (const p of [0, 1, Number.NaN, 1.2])
      assert.match(reason(currentForecast(row({ pHomeWin: p }), GAME, NOW)), /not a probability/);
  });
});

void describe("when the batch job refreshes", () => {
  const game = { gameId: "2026_13_CAR_TB", kickoffMs: KICK };
  const stored = (over: Partial<ServingRow> = {}) => [row(over)];

  void it("only games inside eight days that have not kicked off are kept", () => {
    const games = [
      { gameId: "past", kickoffMs: NOW - 1 },
      { gameId: "soon", kickoffMs: NOW + HOUR },
      { gameId: "edge", kickoffMs: NOW + SERVING_HORIZON_MS },
      { gameId: "far", kickoffMs: NOW + SERVING_HORIZON_MS + 1 },
    ];
    assert.deepEqual(
      upcoming(games, NOW).map((g) => g.gameId),
      ["soon", "edge"],
    );
  });

  void it("no refresh while every stored forecast is current, and none with no games", () => {
    assert.equal(refreshReason([game], stored(), NOW), null);
    assert.equal(refreshReason([], [], NOW), null);
  });

  void it("a missing, moved or twelve-hour-old forecast triggers one", () => {
    assert.match(refreshReason([game], [], NOW) ?? "", /no stored forecast/);
    assert.match(refreshReason([game], stored({ kickoffMs: KICK + HOUR }), NOW) ?? "", /moved/);
    assert.match(
      refreshReason([game], stored({ computedMs: NOW - REFRESH_AFTER_MS - 1 }), NOW) ?? "",
      /more than 12 hours old/,
    );
  });

  void it("the final day and the final hour each get a forecast built inside them", () => {
    const day = KICK - 24 * HOUR;
    assert.equal(refreshReason([game], stored({ computedMs: day - HOUR }), day - 1), null);
    assert.match(
      refreshReason([game], stored({ computedMs: day - HOUR }), day) ?? "",
      /inside its final day/,
    );
    assert.equal(refreshReason([game], stored({ computedMs: day + 1 }), day + HOUR), null);
    const hour = KICK - HOUR;
    assert.equal(modeAt(KICK, hour - 1), "report");
    assert.equal(modeAt(KICK, hour), "inactives");
    assert.match(
      refreshReason([game], stored({ computedMs: hour - 60_000 }), hour) ?? "",
      /inside its final hour/,
    );
    assert.equal(
      refreshReason([game], stored({ computedMs: hour + 1, decision: "inactives" }), hour + 60_000),
      null,
    );
  });
});

void describe("the rows a refresh writes", () => {
  const ref = { model: "v_adjustments", version: "task-004+0f45c5191a20" };
  const g = (gameId: string, kickoffMs: number, espnId: string | null = "401") => ({
    gameId,
    season: 2026,
    kickoffMs,
    espnId,
  });

  void it("uses the rule in force for each game and leaves out what cannot be served", () => {
    const games = [
      g("day", NOW + 30 * HOUR),
      g("hour", NOW + 30 * 60_000, "402"),
      g("no-id", NOW + 30 * HOUR, null),
      g("no-forecast", NOW + 30 * HOUR),
      g("bad", NOW + 30 * HOUR),
    ];
    const plan = planServing(
      ref,
      games,
      new Map([
        [
          "report",
          new Map([
            ["day", 0.61],
            ["hour", 0.1],
            ["no-id", 0.5],
            ["bad", 1],
          ]),
        ],
        [
          "inactives",
          new Map([
            ["hour", 0.72],
            ["day", 0.9],
          ]),
        ],
      ]),
      NOW,
    );
    assert.deepEqual(
      plan.rows.map((r) => [r.gameId, r.decision, r.pHomeWin, r.providerEventId]),
      [
        ["day", "report", 0.61, "401"],
        ["hour", "inactives", 0.72, "402"],
      ],
    );
    assert.deepEqual(
      plan.skipped.map((s) => s.gameId),
      ["no-id", "no-forecast", "bad"],
    );
    assert.equal(plan.rows[0]?.modelVersion, ref.version);
  });
});

void describe("what a store-served model shows", () => {
  const estimator: SportsAnalysis = {
    probabilityBps: 6200,
    method: "transparent estimator",
    evidence: [{ factor: "record", detail: "6-2 vs 2-6", effectBps: 900 }],
    riskFactors: ["a player is listed out"],
    discrepancyBps: 400,
    confidence: "high",
    suggestedAction: { kind: "consider_buy_yes", rationale: "estimator above market" },
    attribution: {
      units: "bps",
      baselineBps: 5000,
      terms: [{ factor: "record", effectBps: 1200 }],
      sumBps: 6200,
      clampedTo: null,
      finalBps: 6200,
    },
    injuryContributions: { team: [], opponent: [] },
    disclaimers: ["not advice"],
  };
  const served = {
    bps: 7100,
    source: "model" as const,
    model: "v_adjustments",
    version: "task-004+0f45c5191a20",
    statement: "Mantua's production model (v_adjustments) for NFL win probability.",
  };

  void it("its number, none of the estimator's arithmetic, and no suggestion to act", () => {
    const a = servedAnalysis(estimator, served);
    assert.equal(a.probabilityBps, 7100);
    assert.match(a.method, /team rating from results, home field and the starting quarterbacks/);
    assert.deepEqual(a.evidence, []);
    assert.deepEqual(a.attribution.terms, []);
    assert.equal(a.attribution.finalBps, 7100);
    assert.equal(a.discrepancyBps, 7100 - 5800, "against the same market price the estimator used");
    assert.deepEqual(a.suggestedAction, { kind: "hold", rationale: NO_SIGNAL_HOLD });
    assert.equal(a.confidence, "low");
    assert.ok(a.disclaimers.includes(NO_BREAKDOWN));
    assert.ok(a.disclaimers.includes(served.statement));
    assert.deepEqual(a.riskFactors, estimator.riskFactors, "observations about the data stay");
  });

  void it("with no market price there is no gap; the estimator itself is unchanged", () => {
    assert.equal(
      servedAnalysis({ ...estimator, discrepancyBps: null }, served).discrepancyBps,
      null,
    );
    const own = { ...served, model: "v_fix_structural" };
    assert.equal(servedAnalysis(estimator, own), estimator);
  });

  void it("the lifecycle can promote exactly the models the serving path can run", () => {
    assert.deepEqual([...SERVABLE].sort(), ["v_adjustments", "v_fix_structural"]);
    assert.deepEqual([...STORE_SERVED], ["v_adjustments"]);
  });
});
