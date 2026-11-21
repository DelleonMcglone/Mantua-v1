/**
 * Task 012 (D-164) — the coverage report as Markdown, for the operator and
 * the `venue-data:coverage` command. No venue price level appears in it,
 * only coverage, spread, depth and feed statistics.
 */

import type { CoverageReport } from "./coverage.ts";

const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const show = (v: number | null, unit = ""): string => (v === null ? "—" : `${String(v)}${unit}`);

/**
 * Render the report.
 * @param r the report
 * @returns Markdown text
 */
export function renderCoverage(r: CoverageReport): string {
  const out = [
    `# Venue data coverage — ${iso(r.day.from)} (UTC)`,
    "",
    `Games kicking off in the next 7 days: ${String(r.games)}.`,
    "",
  ];
  if (r.venues.length === 0)
    out.push("No venue data for this day: the feed did not run and no contract is mapped.", "");
  for (const v of r.venues) {
    out.push(
      `## ${v.venue}`,
      "",
      "| Measure | Value |",
      "| --- | --- |",
      `| Games with a mapped contract | ${String(v.mappedGames)} |`,
      `| Games with contracts only in the review queue | ${String(v.queuedOnlyGames)} |`,
      `| Average spread (probability) | ${show(v.avgSpread)} |`,
      `| Average depth within 2¢ of mid | ${show(v.avgDepth2cUsd, " USD")} |`,
      `| Minutes running / connected | ${String(v.runningMinutes)} / ${String(v.connectedMinutes)} |`,
      `| Connected share of running time | ${show(v.connectedPctOfRunning, "%")} |`,
      `| Stale incidents / resyncs / disconnects | ${String(v.staleIncidents)} / ${String(v.resyncs)} / ${String(v.disconnects)} |`,
      `| Quality flags | ${Object.entries(v.quality)
        .map(([k, c]) => `${k} ${String(c)}`)
        .join(", ")} |`,
      "",
    );
  }
  out.push(
    `Games with no venue contract: ${r.gamesWithoutContract.length === 0 ? "none" : r.gamesWithoutContract.join(", ")}.`,
    "",
  );
  return out.join("\n");
}
