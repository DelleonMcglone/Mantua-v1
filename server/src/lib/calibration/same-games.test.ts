import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sameGames, sameGamesMd } from "./same-games.ts";
import type { GameForecast } from "./scorecard-types.ts";

const row = (gameId: string, p: number, y: 0 | 1, pMarket: number | null = 0.6): GameForecast => ({
  gameId,
  season: 2025,
  kickoffMs: 0,
  p,
  y,
  pMarket,
  pBase: 0.55,
  segments: {},
});

void describe("same-games comparison (Task 006)", () => {
  const a = [row("g1", 0.7, 1), row("g2", 0.4, 0), row("g3", 0.6, 1), row("g4", 0.2, 0)];
  const b = [row("g2", 0.5, 0), row("g3", 0.5, 1), row("g4", 0.5, 0), row("g5", 0.9, 1)];
  const s = sameGames(
    [
      { forecaster: "a", decision: "d", rows: a },
      { forecaster: "b", decision: "d", rows: b },
    ],
    1,
    200,
  );
  void it("scores every forecaster on the intersection only", () => {
    assert.equal(s.games, 3);
    const ra = s.rows.find((r) => r.forecaster === "a");
    assert.ok(ra && Math.abs((ra.brier ?? 0) - (0.16 + 0.16 + 0.04) / 3) < 1e-12);
    const rb = s.rows.find((r) => r.forecaster === "b");
    assert.ok(rb && Math.abs((rb.brier ?? 0) - 0.25) < 1e-12);
  });
  void it("ranks by the paired Brier difference to the market, best first", () => {
    assert.deepEqual(
      s.rows.map((r) => r.forecaster),
      ["a", "b"],
    );
    assert.ok(sameGamesMd("t", s).includes("3 games every forecaster scored"));
  });
  void it("no common games: zero games, no numbers, no crash", () => {
    const none = sameGames(
      [
        { forecaster: "a", decision: "d", rows: a.slice(0, 1) },
        { forecaster: "b", decision: "d", rows: b.slice(3) },
      ],
      1,
      50,
    );
    assert.equal(none.games, 0);
    assert.equal(none.rows[0].brier, null);
  });
});
