/**
 * Task 009 — the weekly slate in Markdown: one line per game in slate
 * order (synthesis gap, largest model gap, evidence flag, models above and
 * below the market), then each game's summary, all from the structured
 * explanations.
 */

import { f, pct, table } from "../lib/calibration/md-kit.ts";
import type { Explanation } from "../lib/explain/explain.ts";
import type { SlateLine } from "../lib/explain/slate.ts";

export function slateMd(
  meta: {
    asOf: string;
    season: number;
    week: number;
    games: number;
    priced: number;
    snapshots: string;
    trackRecordRun: string;
  },
  lines: readonly SlateLine[],
  exps: readonly Explanation[],
): string {
  const byId = new Map(exps.map((e) => [e.gameId, e]));
  return [
    `# Slate — ${String(meta.season)} week ${String(meta.week)}, as of ${meta.asOf}`,
    `${String(meta.games)} unplayed games, ${String(meta.priced)} with a market. Models in their kickoff − 24 h configuration with the data that exists now; track record from \`${meta.trackRecordRun}\`; ${meta.snapshots}.`,
    table(
      [
        "Game",
        "Market (home)",
        "Synthesis gap (log-odds)",
        "Evidence flag",
        "Largest model gap",
        "Above / below market",
        "Advice",
      ],
      lines.map((l) => [
        l.gameId,
        pct(l.market),
        f(l.synthesisGap, 3),
        l.evidence ? "on" : "off",
        l.largest ? `${l.largest.model} ${f(l.largest.gapLogit, 2)}` : "—",
        `${String(l.above)} / ${String(l.below)}`,
        byId.get(l.gameId)?.advice ?? "—",
      ]),
    ),
    "## Summaries",
    ...lines.map(
      (l) => `- **${l.gameId}**: ${byId.get(l.gameId)?.summary ?? "no explanation (no market)"}`,
    ),
  ].join("\n\n");
}
