/**
 * Task 014 — the EV bias backtest as Markdown: the basis (before costs),
 * the saved configuration, and realized ÷ predicted and the mean
 * difference with their CIs, overall, by EV bucket and by label.
 */

import type { biasReport } from "./bias.ts";

type Report = ReturnType<typeof biasReport>;
type Row = Report["overall"];

const ci = (c: { lo: number; hi: number } | null): string =>
  c === null ? "—" : `[${String(c.lo)}, ${String(c.hi)}]`;
const num = (x: number | null): string => (x === null ? "—" : String(x));
const line = (name: string, r: Row): string =>
  `| ${name} | ${String(r.n)} | ${num(r.ratio)} | ${ci(r.ratioCi)} | ${num(r.meanDiff)} | ${ci(r.meanDiffCi)} |`;

/**
 * @param r the report
 * @param generatedAt ISO time of the run
 */
export function renderBias(r: Report, generatedAt: string): string {
  const head =
    "| Group | n | Realized ÷ predicted | 95% CI | Mean realized − predicted | 95% CI |\n| --- | --- | --- | --- | --- | --- |";
  return [
    `# EV bias backtest — ${generatedAt}`,
    "",
    `**Basis:** ${r.basis}. Seed ${String(r.config.seed)}, ${String(r.config.resamples)} resamples, ${String(r.config.sizeContracts)} contracts per entry, decision times ${r.config.decisions.join(" and ")}.`,
    "",
    ...(r.note
      ? [
          `**${r.note.charAt(0).toUpperCase()}${r.note.slice(1)}.** The report has nothing to measure yet; it is not evidence either way.`,
          "",
        ]
      : []),
    head,
    line("All", r.overall),
    ...r.byBucket.map((b) => line(`EV ${b.bucket}`, b)),
    ...r.byLabel.map((b) => line(`Label: ${b.label}`, b)),
    "",
  ].join("\n");
}
