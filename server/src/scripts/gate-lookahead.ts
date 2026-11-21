/**
 * Task 011 — the look-ahead audit by future-data invariance.
 *
 *   npm run gate:lookahead -w @mantua/server -- [data=<nflverse cache dir>] [pairs=20]
 *     [strata=<per stratum and decision time> out=<file name>]   (extended, review finding 3)
 *
 * Draws (game, decision time) pairs from 2025 with seed 20261121. For each,
 * every datum dated after the forecast's as_of is removed (truncate.ts),
 * every candidate is rebuilt and compared with its forecast from the full
 * data (|Δp| ≤ 1e−12). A changed forecast is rebuilt again with the game's
 * own snap rows put back, then with its recorded starters put back, to name
 * the input. Also 20 synthesis cases (market-only production versions) on
 * consensus snapshots truncated at the as_of. Writes lookahead.json into
 * docs/benchmarks/gate-011-<date>/. With strata=, the pairs are drawn
 * balanced over QB-change, short-week and other games at each decision time
 * (strata.ts), and no synthesis cases are run.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { DecisionMode } from "../lib/adjust/qb-adjust.ts";
import { OFFSET_MS } from "../lib/adjust/features.ts";
import { seededRandom } from "../lib/calibration/random.ts";
import { drawStratified, strataOf } from "../lib/gate/strata.ts";
import { truncateAt } from "../lib/gate/truncate.ts";
import { forecastsOf, TEST } from "./gate-forecasts.ts";
import { gateSynthesisCases } from "./gate-synthesis.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";
import { REPO } from "./vault-deps.ts";

const TOL = 1e-12;

async function main(): Promise<void> {
  const data = await loadModelData(resolve(arg("data", "../.nflverse-cache")));
  const rnd = seededRandom(20261121);
  const games = data.ctx.games.filter((g) => g.season === TEST && g.homeScore !== null);
  const n = Number(arg("pairs", "20"));
  const per = Number(arg("strata", "0"));
  const byId = new Map(games.map((g) => [g.gameId, g]));
  const strata = strataOf(games, data.ctx.extras);
  type Pair = { game: (typeof games)[number]; mode: DecisionMode };
  const pairs: Pair[] = per
    ? (["report", "inactives"] as const).flatMap((mode) =>
        drawStratified(strata, per, rnd).flatMap((id) => {
          const game = byId.get(id);
          return game ? [{ game, mode }] : [];
        }),
      )
    : Array.from({ length: n }, () => ({
        game: games[Math.floor(rnd() * games.length)],
        mode: rnd() < 0.5 ? "report" : "inactives",
      }));
  const full = new Map<DecisionMode, Map<string, Map<string, number>>>();
  for (const mode of ["report", "inactives"] as const)
    full.set(mode, await forecastsOf(data, mode));
  const results = [];
  for (const { game, mode } of pairs) {
    const T = game.kickoffMs - OFFSET_MS[mode];
    const only = new Set([game.gameId]);
    const cut = await forecastsOf(truncateAt(data, T), mode, only);
    const models = [];
    for (const [model, preds] of full.get(mode) ?? []) {
      const a = preds.get(game.gameId);
      const b = cut.get(model)?.get(game.gameId);
      const delta = a === undefined || b === undefined ? null : Math.abs(a - b);
      models.push({
        model,
        full: a ?? null,
        truncated: b ?? null,
        delta,
        pass: delta !== null && delta <= TOL,
      });
    }
    const failed = models.filter((m) => !m.pass).map((m) => m.model);
    const causes: Partial<Record<"snaps" | "starters", string[]>> = {};
    if (failed.length)
      for (const what of ["snaps", "starters"] as const) {
        const back = await forecastsOf(
          truncateAt(data, T, { gameId: game.gameId, [what]: true }),
          mode,
          only,
        );
        causes[what] = failed.filter(
          (m) =>
            Math.abs(
              (back.get(m)?.get(game.gameId) ?? NaN) -
                (full.get(mode)?.get(m)?.get(game.gameId) ?? NaN),
            ) <= TOL,
        );
      }
    results.push({
      gameId: game.gameId,
      decision: mode,
      stratum: strata.get(game.gameId) ?? null,
      asOf: new Date(T).toISOString(),
      models,
      failed,
      restoredBy: causes,
    });
    console.log(
      `${game.gameId} ${mode}: ${String(models.length - failed.length)}/${String(models.length)} unchanged${failed.length ? `; changed: ${failed.join(", ")}; restored by own snaps: ${(causes.snaps ?? []).join(", ") || "none"}; by recorded starters: ${(causes.starters ?? []).join(", ") || "none"}` : ""}`,
    );
  }
  const synthesis = per ? [] : await gateSynthesisCases(data, 20, rnd);
  const out = resolve(REPO, "docs/benchmarks", `gate-011-${new Date().toISOString().slice(0, 10)}`);
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, arg("out", "lookahead.json")),
    `${JSON.stringify({ schema: "gate-lookahead/1", createdAt: new Date().toISOString(), seed: 20261121, perStratum: per || null, tolerance: TOL, pairs: results, synthesis }, null, 2)}\n`,
  );
  console.log(
    `synthesis: ${String(synthesis.filter((s) => s.pass).length)}/${String(synthesis.length)} unchanged; written: ${out}`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
