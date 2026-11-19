/**
 * Task 003 (D-155) — season-by-season stability, results only. For each
 * test season N a version is rebuilt with the two seasons before N as its
 * calibration window (weights are the version's pinned ones), then scored
 * on N: Brier, calibration slope, sharpness. A fix that works in one
 * season only shows up here. Pure apart from the forecasters' calls.
 */

import { diagnoseBySeason, type SeasonDiagnostic } from "./diagnostics.ts";
import type { BenchGame } from "./forecaster.ts";
import type { Decision } from "./harness.ts";
import { declareThreeWaySplit } from "./oos.ts";
import { forecasterForVersion } from "./version-forecaster.ts";
import type { ModelVersion } from "./versions.ts";

export interface StabilityRow {
  version: string;
  seasons: SeasonDiagnostic[];
}

/**
 * @param seasons the test seasons to score (each needs two earlier seasons in `games`)
 */
export async function stabilityBySeason(
  versions: readonly ModelVersion[],
  games: readonly BenchGame[],
  seasons: readonly number[],
  decision: Decision,
): Promise<StabilityRow[]> {
  const out: StabilityRow[] = [];
  for (const version of versions) {
    const rows: SeasonDiagnostic[] = [];
    for (const season of seasons) {
      const earlier = [...new Set(games.map((g) => g.season))].filter((s) => s < season - 2);
      const split = declareThreeWaySplit(
        earlier.length ? earlier : [season - 3],
        [season - 2, season - 1],
        [season],
      );
      const f = await forecasterForVersion(version, games, split, decision);
      rows.push(...(await diagnoseBySeason(games, f, [season], decision)));
    }
    out.push({ version: version.name, seasons: rows });
  }
  return out;
}
