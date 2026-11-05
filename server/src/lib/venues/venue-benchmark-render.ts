/**
 * Task 101 — the venue benchmark as Markdown, for the operator's eyes.
 * Pure. Renders only what the report carries: counts, the subject's own
 * scores, paired differences against the venue, gaps and agreement — never
 * a venue price (D-139 condition 2).
 */

import type { Comparison, VenueBenchmark } from "./venue-benchmark.ts";

const f4 = (v: number | null): string => (v === null ? "—" : v.toFixed(4));
const pct = (v: number | null): string => (v === null ? "—" : `${(v * 100).toFixed(0)}%`);
const bps = (v: number | null): string => (v === null ? "—" : `${(v / 100).toFixed(1)} pts`);
const ci = (v: [number, number] | null): string =>
  v === null ? "—" : `[${v[0].toFixed(4)}, ${v[1].toFixed(4)}]`;

const SUBJECT_LABEL: Record<Comparison["subject"], string> = {
  legacy: "Legacy model (latest pregame view)",
  shadow_elo: "Shadow Elo (same checkpoint)",
  sportsbook: "Sportsbook line (same checkpoint)",
};

function comparisonRow(c: Comparison): string {
  return `| ${SUBJECT_LABEL[c.subject]} | ${String(c.n)} | ${f4(c.subjectBrier)} | ${f4(c.subjectLogLoss)} | ${f4(c.brierDiffVsVenue)} | ${ci(c.brierDiffCi95)} | ${bps(c.meanAbsGapBps)} | ${pct(c.sameFavourite)} |`;
}

export function renderVenueBenchmark(r: VenueBenchmark): string {
  const lines: string[] = [
    `# Venue benchmark — ${r.venue} (internal)`,
    "",
    `Generated ${r.generatedAt}. Terms effective date on the ledger: ${r.termsEffectiveDate}.`,
    "",
    `> ${r.disclosure}`,
    "",
    "## Coverage",
    "",
    `- Venue rows: ${String(r.coverage.rows)} across ${String(r.coverage.games)} games (quarantined: ${String(r.coverage.quarantinedRows)}).`,
    `- By checkpoint: ${
      Object.entries(r.coverage.byLabel)
        .map(([k, v]) => `${k} ${String(v)}`)
        .join(", ") || "none"
    }.`,
    "",
  ];
  for (const c of r.checkpoints) {
    lines.push(
      `## Checkpoint ${c.checkpoint}`,
      "",
      `Games with a venue quote: ${String(c.venueGames)}; of those settled: ${String(c.settled)}.`,
      "",
      "| Subject | Paired | Subject Brier | Subject log loss | Brier diff (subject − venue) | 95% CI | Mean abs gap | Same favourite |",
      "| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |",
      ...c.comparisons.map(comparisonRow),
      "",
      "A negative Brier difference favours the subject; the interval is a seeded bootstrap over the paired per-game differences.",
      "",
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}
