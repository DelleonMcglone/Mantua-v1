/**
 * Task 011 — the synthesis cases of the look-ahead audit: for random 2025
 * games and decision times, the production synthesis version (market only)
 * computed from every consensus snapshot and from only the snapshots at or
 * before the as_of must agree exactly. Reads the local database's Task
 * 001 consensus; with no database, returns no cases and says so.
 */

import type { DecisionMode } from "../lib/adjust/qb-adjust.ts";
import { OFFSET_MS } from "../lib/adjust/features.ts";
import { consensusAsOf } from "../lib/odds/as-of.ts";
import { LABEL } from "./evidence-shared.ts";
import { snapshots } from "./explain-market.ts";
import { synthesizeFrom } from "../lib/synthesis/synthesize.ts";
import { readRegistry, REGISTRY_PATH } from "./synthesis-write.ts";
import { TEST } from "./gate-forecasts.ts";
import type { ModelData } from "./models-data.ts";

export async function gateSynthesisCases(d: ModelData, n: number, rnd: () => number) {
  const games = d.ctx.games.filter((g) => g.season === TEST);
  const snaps = await snapshots(games);
  if (!("points" in snaps)) return [{ gameId: "-", decision: "-", pass: false, note: snaps.note }];
  const reg = readRegistry(REGISTRY_PATH);
  return Array.from({ length: n }, () => {
    const g = games[Math.floor(rnd() * games.length)];
    const mode: DecisionMode = rnd() < 0.5 ? "report" : "inactives";
    const T = g.kickoffMs - OFFSET_MS[mode];
    const v = reg.versions.find((x) => x.id === reg.production[LABEL[mode]]);
    const all = snaps.points.get(g.gameId) ?? [];
    const at = (pts: typeof all) => {
      const p = consensusAsOf(pts, T);
      return v
        ? synthesizeFrom(v, g.gameId, T, p ? { p: p.homeProb, asOf: p.asOfMs } : null, {}).p
        : null;
    };
    const a = at(all);
    const b = at(all.filter((p) => p.asOfMs <= T));
    return {
      gameId: g.gameId,
      decision: mode,
      full: a,
      truncated: b,
      pass: a === b,
      note: v ? "" : "no production version",
    };
  });
}
