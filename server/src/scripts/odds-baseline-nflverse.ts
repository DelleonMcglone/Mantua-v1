/**
 * Task 001 (D-152) — the free market-only baseline: nflverse's one closing
 * moneyline per regular-season game, proportional no-vig, scored against
 * finals. No key, no database. The cross-check the closing consensus is
 * compared with once the backfill has run.
 *
 *   npm run odds:baseline-nflverse -w @mantua/server -- [seasons=2020-2025]
 */

import { scoreSet } from "../lib/forecast/scoring.ts";
import { NFLVERSE_GAMES_URL, parseNflverseGames } from "../lib/forecast/nflverse.ts";
import { arg, seasonRange } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";

const f = (n: number | null): string => (n === null ? "—" : n.toFixed(4));

async function main(): Promise<void> {
  const seasons = seasonRange(arg("seasons", "2020-2025"));
  const res = await fetch(NFLVERSE_GAMES_URL, { redirect: "follow" });
  if (!res.ok) throw new Error(`nflverse ${String(res.status)}`);
  const csv = await res.text();
  console.log("| Season | Games | With closing ML | Scored | Ties | Brier | Log loss |");
  console.log("| --- | --- | --- | --- | --- | --- | --- |");
  for (const season of seasons) {
    const games = parseNflverseGames(csv, season);
    const withLine = games.filter((g) => g.closingHomeBps !== null);
    const pairs: { p: number; y: 0 | 1 }[] = [];
    let ties = 0;
    for (const g of withLine) {
      if (g.homeScore === null || g.awayScore === null) continue;
      if (g.homeScore === g.awayScore) ties += 1;
      else
        pairs.push({
          p: (g.closingHomeBps as number) / 10_000,
          y: g.homeScore > g.awayScore ? 1 : 0,
        });
    }
    const s = scoreSet(pairs);
    console.log(
      `| ${String(season)} | ${String(games.length)} | ${String(withLine.length)} | ${String(s.n)} | ${String(ties)} | ${f(s.brier)} | ${f(s.logLoss)} |`,
    );
  }
}

main().catch((e: unknown) => {
  console.error(errorText(e));
  process.exit(1);
});
