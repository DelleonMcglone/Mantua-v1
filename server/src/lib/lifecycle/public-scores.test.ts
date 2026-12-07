/** Beta iteration 5 — the scores list: off without a model, and only current forecasts. */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publicScores } from "./public-scores.ts";
import type { ServingRow } from "./serving-forecast.ts";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const KICK = Date.parse("2026-12-13T18:00:00Z");
const REF = { model: "v_adjustments", version: "task-004+0f45c5191a20" };
const row = (id: string, over: Partial<ServingRow> = {}): ServingRow => ({
  model: REF.model,
  modelVersion: REF.version,
  gameId: `g-${id}`,
  providerEventId: id,
  decision: "report",
  pHomeWin: 0.641,
  kickoffMs: KICK,
  computedMs: NOW - 3_600_000,
  ...over,
});
const game = (id: string, status = "scheduled", kickoffMs = KICK) => ({
  providerEventId: id,
  status,
  kickoffMs,
});

describe("public Mantua scores", () => {
  it("is off without a score model", () => {
    assert.deepEqual(publicScores(null, [row("1")], [game("1")], NOW), {
      status: "off",
      scores: [],
    });
  });

  it("lists the current forecast of each upcoming game", () => {
    const out = publicScores(
      REF,
      [row("1"), row("2", { pHomeWin: 0.2 })],
      [game("1"), game("2")],
      NOW,
    );
    assert.equal(out.status, "on");
    assert.deepEqual(
      out.scores.map((s) => [s.providerEventId, s.homeBps]),
      [
        ["1", 6410],
        ["2", 2000],
      ],
    );
  });

  it("leaves out a game that started, moved, went stale or is unknown to the feed", () => {
    const out = publicScores(
      REF,
      [
        row("started"),
        row("moved"),
        row("stale", { computedMs: NOW - 37 * 3_600_000 }),
        row("unknown"),
        row("ok"),
      ],
      [
        game("started", "in_progress"),
        game("moved", "scheduled", KICK + 3_600_000),
        game("stale"),
        game("ok"),
      ],
      NOW,
    );
    assert.deepEqual(
      out.scores.map((s) => s.providerEventId),
      ["ok"],
    );
  });
});
