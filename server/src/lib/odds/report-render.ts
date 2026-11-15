/**
 * Task 001 (D-152) — the coverage report and the join as Markdown, the
 * shape the task doc and the owner's review read. Numbers only; no
 * provider price is reproduced here beyond the consensus the feed itself
 * computed.
 */

import type { JoinResult } from "./join.ts";
import { QUALITY_THRESHOLDS } from "./quality.ts";
import type { SeasonCoverage } from "./report-coverage.ts";

const f = (n: number | null, d = 4): string => (n === null ? "—" : n.toFixed(d));
const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;

export function renderCoverage(rows: readonly SeasonCoverage[]): string {
  const out: string[] = [];
  out.push("## Coverage by season\n");
  out.push(
    "| Season | Games | REG | Matched | % REG matched | Closing line | % REG closing | Avg books at close | Unmatched events | Ambiguous |",
  );
  out.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const r of rows)
    out.push(
      `| ${String(r.season)} | ${String(r.games)} | ${String(r.regularSeasonGames)} | ${String(r.matchedGames)} | ${pct(r.pctRegularSeasonMatched)} | ${String(r.withClosingLine)} | ${pct(r.pctRegularSeasonClosing)} | ${f(r.avgBooksAtClose, 1)} | ${String(r.unmatchedEvents)} | ${String(r.ambiguousEvents)} |`,
    );
  out.push("\n## Market-only baseline (closing consensus vs finals; ties excluded)\n");
  out.push("| Season | Scored | Ties | Brier | Log loss |");
  out.push("| --- | --- | --- | --- | --- |");
  for (const r of rows)
    out.push(
      `| ${String(r.season)} | ${String(r.baseline.scored)} | ${String(r.baseline.ties)} | ${f(r.baseline.brier)} | ${f(r.baseline.logLoss)} |`,
    );
  out.push("\n## Data-quality flags (closing rows and game-level)\n");
  out.push(
    `Thresholds: overround in [${String(QUALITY_THRESHOLDS.minOverround)}, ${String(QUALITY_THRESHOLDS.maxOverround)}], stale quote > ${String(QUALITY_THRESHOLDS.staleQuoteMs / 3_600_000)} h, book gap > ${String(QUALITY_THRESHOLDS.maxBookGap)}, closing older than ${String(QUALITY_THRESHOLDS.closingStaleMs / 3_600_000)} h.\n`,
  );
  out.push("| Season | Flag | Count |");
  out.push("| --- | --- | --- |");
  for (const r of rows)
    for (const [flag, n] of Object.entries(r.flagCounts).sort())
      out.push(`| ${String(r.season)} | ${flag} | ${String(n)} |`);
  for (const r of rows) {
    if (r.gamesMissingClosing.length === 0) continue;
    const shown = r.gamesMissingClosing.slice(0, 25).join(", ");
    const more =
      r.gamesMissingClosing.length > 25 ? ` … (${String(r.gamesMissingClosing.length)} total)` : "";
    out.push(`\nGames without a closing line, ${String(r.season)}: ${shown}${more}`);
  }
  return out.join("\n");
}

export function renderJoin(season: number, j: JoinResult): string {
  const out: string[] = [];
  out.push(
    `\n## Sample join, ${String(season)}: results-only estimator vs consensus (T−1 h) and closing\n`,
  );
  out.push(
    `Paired ${String(j.paired)} games (${String(j.unpaired)} forecasts without an outcome or a consensus).\n`,
  );
  out.push("| Subject | n | Brier | Log loss |");
  out.push("| --- | --- | --- | --- |");
  out.push(
    `| Mantua estimator (replay) | ${String(j.model.n)} | ${f(j.model.brier)} | ${f(j.model.logLoss)} |`,
  );
  out.push(
    `| Consensus at T−1 h | ${String(j.market.n)} | ${f(j.market.brier)} | ${f(j.market.logLoss)} |`,
  );
  out.push(
    `| Consensus at close | ${String(j.closing.n)} | ${f(j.closing.brier)} | ${f(j.closing.logLoss)} |`,
  );
  if (j.pairedBrierDiff) {
    out.push(
      `\nPaired Brier difference (estimator − T−1 h consensus): ${f(j.pairedBrierDiff.mean)} [${f(j.pairedBrierDiff.ci95[0])}, ${f(j.pairedBrierDiff.ci95[1])}]; mean |gap| ${f(j.meanAbsGap, 3)}; same favourite ${String(j.sameFavourite)} / ${String(j.paired)}.`,
    );
  }
  return out.join("\n");
}
