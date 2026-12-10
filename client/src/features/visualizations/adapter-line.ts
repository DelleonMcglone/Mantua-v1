/**
 * Task 116 — the sportsbook line Mantua recorded for a game, from the
 * snapshot of `mantua_analyze_market`: its first and its latest
 * observation, as two observed points (one, when only one was recorded).
 * The lines between are not in the result and are not drawn.
 */
import { bps, count, iso, rec, str } from "./guards.ts";
import type { HistoryPoint, Visualization } from "./visualization-types.ts";

/**
 * @param snapshot the analysis result's game snapshot
 * @param home the home team, which the line prices
 * @param id the game's id, for the chart's stable id
 */
export function recordedLine(
  snapshot: Record<string, unknown>,
  home: string,
  id: string,
): Visualization[] {
  const l = rec(snapshot["line"]);
  const observations = count(l?.["observations"]);
  const first = bps(l?.["firstHomeBps"]);
  const latest = bps(l?.["latestHomeBps"]);
  const firstAt = iso(l?.["firstAt"]);
  const latestAt = iso(l?.["latestAt"]);
  if (!l || !observations || first === null || latest === null || !firstAt || !latestAt) return [];
  const points: HistoryPoint[] =
    observations === 1 || firstAt === latestAt
      ? [{ t: latestAt, price: latest / 10_000 }]
      : [
          { t: firstAt, price: first / 10_000 },
          { t: latestAt, price: latest / 10_000 },
        ];
  const book = str(l["sportsbook"]);
  return [
    {
      kind: "probability_history",
      id: `probability_history:line:${id}`,
      title: `${home} to win: recorded sportsbook line`,
      outcome: home,
      series: [
        {
          key: "sportsbook",
          label: book ? `Sportsbook line (${book})` : "Sportsbook line, vig removed",
          mantuaPool: false,
          points,
          observations,
        },
      ],
      link: null,
      source: "Sportsbook lines Mantua recorded",
      asOf: latestAt,
      notes:
        observations > 2
          ? [
              `The first and the latest of ${String(observations)} recorded lines; the ones between are not in this read.`,
            ]
          : [],
    },
  ];
}
