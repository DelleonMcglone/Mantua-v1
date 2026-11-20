/**
 * Task 008 — the 2025 decision-time market for the as-of check: the Task
 * 001 consensus (Odds API, median, proportional no-vig) as it stood at
 * kickoff − 24 h and − 1 h, from the database the script is pointed at.
 * The database client is loaded only here, so the evaluation runs without
 * one; a missing table or connection returns null with the reason. Reads
 * only.
 */

import type { DecisionMode } from "../lib/adjust/qb-adjust.ts";
import { OFFSET_MS } from "../lib/adjust/features.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import { consensusAsOf } from "../lib/odds/as-of.ts";
import { errorText } from "../lib/error-text.ts";
import type { Built } from "./evidence-shared.ts";

export interface DecisionMarkets {
  maps: Record<DecisionMode, Map<string, number>>;
  note: string;
}

/** @returns game id → consensus at each decision time for the season's games, or null with why */
export async function decisionMarkets(
  b: Built,
  season: number,
): Promise<DecisionMarkets | { maps: null; note: string }> {
  try {
    const { db } = await import("../db/client.ts");
    const games = b.data.ctx.games.filter((g) => g.season === season);
    const { loader, data } = await loadConsensus(
      db,
      games.map((g) => g.gameId),
    );
    const maps: Record<DecisionMode, Map<string, number>> = {
      report: new Map(),
      inactives: new Map(),
    };
    for (const g of games) {
      const points = await loader(g.gameId);
      for (const mode of ["report", "inactives"] as const) {
        const row = consensusAsOf(points, g.kickoffMs - OFFSET_MS[mode]);
        if (row) maps[mode].set(g.gameId, row.homeProb);
      }
    }
    return {
      maps,
      note: `Odds API consensus (median, proportional no-vig) at the decision time, ${String(maps.inactives.size)} of ${String(games.length)} ${String(season)} games at kickoff − 1 h and ${String(maps.report.size)} at − 24 h; ${String(data.consensusRows)} consensus rows read`,
    };
  } catch (e) {
    return { maps: null, note: `unavailable (${errorText(e).split("\n")[0]})` };
  }
}
