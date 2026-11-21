/**
 * Task 011 — the run registry scan: every season list in every run
 * config (any key path under `config`) is checked for vault seasons
 * (2006–2009). The vault runs (the evaluation and its logged reproductions) may list them only as their test
 * seasons. Returns each other use with its run and path. Pure.
 */

import { isVaultSeason } from "../vault/seasons.ts";

export interface RunConfig {
  runId: string;
  config: unknown;
}

export function vaultSeasonUses(
  runs: readonly RunConfig[],
  vaultRunIds: readonly string[],
): { runId: string; path: string; seasons: number[] }[] {
  const hits: { runId: string; path: string; seasons: number[] }[] = [];
  for (const r of runs) {
    const walk = (x: unknown, path: string): void => {
      if (Array.isArray(x)) {
        const v = x.filter((s): s is number => typeof s === "number" && isVaultSeason(s));
        const allowed = vaultRunIds.includes(r.runId) && /\.tests$/.test(path);
        if (v.length && !allowed) hits.push({ runId: r.runId, path, seasons: v });
        x.forEach((y, i) => {
          if (y && typeof y === "object") walk(y, `${path}.${String(i)}`);
        });
        return;
      }
      if (x && typeof x === "object")
        for (const [k, y] of Object.entries(x)) walk(y, `${path}.${k}`);
    };
    walk(r.config, "config");
  }
  return hits;
}
