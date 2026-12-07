/** Beta iteration 5 — GET /api/markets/scores: off without the switch, the list with it, 503 on a failed read. */
import assert from "node:assert/strict";
import express from "express";
import type { Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { createMarketScoresRouter, type ScoreDeps } from "./market-scores.ts";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const KICK = Date.parse("2026-12-13T18:00:00Z");
const REF = { model: "v_adjustments", version: "v1" };
let ref: typeof REF | null = REF;
let fail = false;
const DEPS: ScoreDeps = {
  scoreModel: () => Promise.resolve(ref),
  forecasts: () =>
    fail
      ? Promise.reject(new Error("db down"))
      : Promise.resolve([
          {
            model: REF.model,
            modelVersion: REF.version,
            gameId: "2026_14_JAX_CHI",
            providerEventId: "401",
            decision: "report" as const,
            pHomeWin: 0.641,
            kickoffMs: KICK,
            computedMs: NOW - 3_600_000,
          },
        ]),
  games: (ids) =>
    Promise.resolve(
      ids.map((id) => ({ providerEventId: id, status: "scheduled", kickoffMs: KICK })),
    ),
  now: () => NOW,
};

describe("GET /api/markets/scores", () => {
  let server: Server;
  let base = "";
  before(async () => {
    const app = express();
    app.use(createMarketScoresRouter(DEPS, false));
    await new Promise<void>((r) => {
      server = app.listen(0, () => {
        r();
      });
    });
    const a = server.address();
    base = `http://127.0.0.1:${String(typeof a === "object" && a ? a.port : 0)}`;
  });
  after(() => {
    server.close();
  });

  it("lists the model's probability per game with the switch on", async () => {
    const body = (await (await fetch(`${base}/api/markets/scores`)).json()) as {
      status: string;
      model: string;
      note: string;
      scores: { providerEventId: string; homeBps: number }[];
    };
    assert.equal(body.status, "on");
    assert.equal(body.model, "v_adjustments");
    assert.match(body.note, /not a guarantee/);
    assert.deepEqual(
      body.scores.map((s) => [s.providerEventId, s.homeBps]),
      [["401", 6410]],
    );
  });

  it("is off, with no scores, while the switch is off", async () => {
    ref = null;
    const body = await (await fetch(`${base}/api/markets/scores`)).json();
    assert.deepEqual(body, { status: "off", scores: [] });
    ref = REF;
  });

  it("answers 503 when the read fails", async () => {
    fail = true;
    const res = await fetch(`${base}/api/markets/scores`);
    assert.equal(res.status, 503);
    fail = false;
  });
});
