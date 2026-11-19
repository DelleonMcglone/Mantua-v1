/**
 * Task 001 (D-152) — the coverage, data-quality and baseline report.
 *
 *   npm run odds:report -w @mantua/server -- [seasons=2020-2025] [join=2025] [out=path.md]
 *
 * Reads the stored schedule, mappings and consensus rows and renders the
 * coverage per season, the market-only Brier / log loss of the closing
 * consensus, the flags, and the unmatched lists. `join=<season>` adds the
 * sample join: the Task 079 results-only replay for that season beside the
 * consensus at T−1 h and at close.
 */

import { writeFileSync } from "node:fs";
import { db } from "../db/client.ts";
import { reconstructSeason, type GameRow } from "../lib/forecast/reconstruct.ts";
import { joinWithConsensus, type JoinRow } from "../lib/odds/join.ts";
import { coverageBySeason } from "../lib/odds/report-coverage.ts";
import { readCoverageInput } from "../lib/odds/report-read.ts";
import { renderCoverage, renderJoin } from "../lib/odds/report-render.ts";
import { arg, seasonRange } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";

const abbr = (key: string): string => key.replace(/^nfl:/, "");

async function main(): Promise<void> {
  const seasons = seasonRange(arg("seasons", "2020-2025"));
  const input = await readCoverageInput(db, seasons);
  let md = `# Historical odds feed — report (${new Date().toISOString()})\n\n${renderCoverage(coverageBySeason(input))}\n`;
  const join = arg("join", "");
  if (join) {
    const season = Number(join);
    const games: GameRow[] = input.games
      .filter((g) => g.season === season)
      .map((g) => ({
        id: g.gameId,
        startsAt: g.kickoffMs,
        home: abbr(g.homeTeamKey),
        away: abbr(g.awayTeamKey),
        homeScore: g.homeScore ?? 0,
        awayScore: g.awayScore ?? 0,
        final: g.homeScore !== null && g.awayScore !== null,
        week: g.week,
      }));
    const rows = new Map<string, JoinRow[]>();
    for (const c of input.consensus) rows.set(c.gameId, [...(rows.get(c.gameId) ?? []), c]);
    md += renderJoin(season, joinWithConsensus(reconstructSeason(games), rows)) + "\n";
  }
  const out = arg("out", "");
  if (out) writeFileSync(out, md);
  console.log(md);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
