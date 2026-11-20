/**
 * Task 008 — the live synthesis rows: the frozen production version on the
 * consensus at the recording time (never a later one), one row per due
 * (game, decision), and games without a market counted, not synthesized.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LiveForecastRow } from "../lib/calibration/live.ts";
import { emptyRegistry, register } from "../lib/synthesis/registry.ts";
import { synthesisRows } from "./synthesis-live.ts";

const KICK = 10_000_000;
const row = (gameId: string, model: string): LiveForecastRow => ({
  model,
  modelVersion: "1",
  gameId,
  season: 2026,
  decision: "inactives",
  pHomeWin: 0.7,
  kickoffMs: KICK,
  inputs: {},
});
const registry = register(
  emptyRegistry(),
  {
    decision: "kickoff − 1 h",
    method: "market only",
    lambda: null,
    weights: { a: 0, b: 1, w: {} },
    samples: [],
    gate: { reportId: "r", decision: "kickoff − 1 h", eligible: [], excluded: [] },
    training: { seasons: [2021], rows: 1, market: "m" },
    seed: 1,
    resamples: 0,
  },
  true,
).registry;
const point = (asOfMs: number, homeProb: number) => ({
  asOfMs,
  kickoffMs: KICK,
  homeProb,
  bookCount: 5,
});

describe("synthesisRows", () => {
  it("records the market-only synthesis once per game, from the consensus at the recording time", async () => {
    const load = (id: string) =>
      Promise.resolve(
        id === "g1" ? [point(KICK - 7_200_000, 0.55), point(KICK - 60_000, 0.6)] : [],
      );
    const res = await synthesisRows(
      registry,
      load,
      [row("g1", "elo"), row("g1", "qb"), row("g2", "elo")],
      KICK - 3_600_000,
    );
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].model, "synthesis");
    assert.equal(res.rows[0].modelVersion, registry.production["kickoff − 1 h"]);
    assert.equal(res.rows[0].pHomeWin, 0.55);
    assert.equal(res.noMarket, 1);
  });

  it("refuses to run without a production version for the decision time", async () => {
    await assert.rejects(() =>
      synthesisRows(emptyRegistry(), () => Promise.resolve([]), [row("g1", "elo")], KICK - 1),
    );
  });
});
