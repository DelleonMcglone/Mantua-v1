/**
 * Task 116 — where the two prediction markets differ on the same team,
 * from `mantua_prediction_market_prices`: Polymarket − Kalshi, for games
 * both venues price before kickoff. A venue-to-venue gap, kept apart from
 * any model gap.
 */
import { num } from "./guards.ts";
import type { Divergence, DivergenceRow } from "./visualization-types.ts";

/** Most games the venue-gap chart shows. */
const MAX_ROWS = 8;

/**
 * @param games the result's games, each with its raw row
 * @param asOf when the prices were read
 * @returns the gap chart, or nothing when no pregame gap differs from zero
 */
export function venueGap(
  games: readonly { g: Record<string, unknown>; id: string; outcome: string; matchup: string }[],
  asOf: string | null,
): Divergence[] {
  const rows = games
    .flatMap(({ g, id, outcome, matchup }): DivergenceRow[] => {
      const gap = num(g["venueGapPoints"]);
      return gap !== null && g["venueComparison"] === "pregame"
        ? [{ id, outcome, matchup, gapPoints: gap, detail: null }]
        : [];
    })
    .sort((a, b) => Math.abs(b.gapPoints) - Math.abs(a.gapPoints))
    .slice(0, MAX_ROWS);
  if (!rows.some((r) => r.gapPoints !== 0)) return [];
  return [
    {
      kind: "divergence",
      id: `divergence:venues:${rows
        .map((r) => r.id)
        .sort()
        .join(",")}`,
      title: "Where Polymarket and Kalshi differ",
      comparison: "Polymarket − Kalshi",
      rows,
      source: "Polymarket and Kalshi public prices",
      asOf,
      notes: ["Pregame prices on both venues, same team. A venue-to-venue gap, not a model gap."],
    },
  ];
}
