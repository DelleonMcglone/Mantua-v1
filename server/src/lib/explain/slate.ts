/**
 * Task 009 — the weekly slate: one line per game, sorted by the size of
 * the synthesis gap to the market, then by the largest model gap, with the
 * evidence flag shown. Pure.
 */

import type { Comparison } from "./compare.ts";

export interface SlateLine {
  gameId: string;
  market: number | null;
  synthesisGap: number | null;
  evidence: boolean;
  /** The model furthest from the market, and its gap in log-odds. */
  largest: { model: string; gapLogit: number } | null;
  above: number;
  below: number;
}

export function slate(games: readonly Comparison[]): SlateLine[] {
  const lines = games.map((c) => {
    const models = c.rows.filter((r) => r.kind === "model" && r.gapLogit !== null);
    const top = models.reduce<(typeof models)[number] | null>(
      (a, b) => (!a || Math.abs(b.gapLogit as number) > Math.abs(a.gapLogit as number) ? b : a),
      null,
    );
    return {
      gameId: c.gameId,
      market: c.market,
      synthesisGap: c.synthesisGap,
      evidence: c.evidence,
      largest: top ? { model: top.name, gapLogit: top.gapLogit as number } : null,
      above: c.above.length,
      below: c.below.length,
    };
  });
  const size = (x: number | null | undefined) => Math.abs(x ?? 0);
  return lines.sort(
    (a, b) =>
      size(b.synthesisGap) - size(a.synthesisGap) ||
      size(b.largest?.gapLogit) - size(a.largest?.gapLogit) ||
      a.gameId.localeCompare(b.gameId),
  );
}
