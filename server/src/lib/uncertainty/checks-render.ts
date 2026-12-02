/**
 * Task 015 — the out-of-sample checks and the label-change report as
 * Markdown.
 */

import type { closingCoverage, evCoverage, widthVsError } from "./checks.ts";
import type { labelChanges } from "./label-change.ts";

export interface ChecksReport {
  generatedAt: string;
  train: number[];
  test: number[];
  scale: number | null;
  splits: {
    split: "train" | "test";
    decision: string;
    tailRatio: number | null;
    coverage: ReturnType<typeof closingCoverage>;
    coverageScaled: ReturnType<typeof closingCoverage>;
    width: ReturnType<typeof widthVsError>;
  }[];
  ev: ReturnType<typeof evCoverage>;
  labels: Awaited<ReturnType<typeof labelChanges>>;
}

const n = (x: number | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);
const ci = (c: { lo: number; hi: number } | null): string =>
  c ? `[${String(c.lo)}, ${String(c.hi)}]` : "—";

/** @param r the report */
export function renderChecks(r: ChecksReport): string {
  const out = [
    `# Uncertainty checks — ${r.generatedAt}`,
    "",
    `Training season(s) ${r.train.join(", ")}; test season(s) ${r.test.join(", ")}. The vault is never read. Intervals are the consensus's own (book disagreement and staleness).`,
    "",
    `**Width scale factor** (one factor, maximum likelihood of the move to the close on training only; reported, not applied until the test season confirms it): ${n(r.scale)}.`,
    "",
    "## Closing-line coverage",
    "",
    "Expected coverage allows for the closing line's own noise (its book bootstrap) and for the measured drift of the consensus from the decision to the close (0.0184 log-odds per √hour, measured on 2025).",
    "",
    "| Split | Decision | Level | n | Observed | 95% CI | Expected | Observed, scaled | Expected, scaled |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const s of r.splits)
    s.coverage.forEach((c, k) => {
      const z = s.coverageScaled.at(k);
      out.push(
        `| ${s.split} | ${s.decision} | ${c.level}% | ${String(c.n)} | ${n(c.observed)} | ${ci(c.observedCi)} | ${n(c.expectedWithAllowance)} | ${n(z?.observed)} | ${n(z?.expectedWithAllowance)} |`,
      );
    });
  out.push(
    "",
    "Median |move| ÷ RMS move from the decision to the close (0.674 for a normal move; lower means heavy tails, where Gaussian expectations understate coverage in the middle):",
    "",
    ...r.splits.map((s) => `- ${s.split}, ${s.decision}: ${n(s.tailRatio)}`),
    "",
    "## Width vs error",
    "",
    "Width in log-odds; error (y − p)² ÷ p(1 − p), whose expectation is 1 for a calibrated probability at any p. A useful interval is wider where the error is larger.",
    "",
    "| Split | Decision | n | Widest − narrowest third | 95% CI | Mean standardized error: narrowest third | middle | widest |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const s of r.splits) {
    const b = (k: number) => {
      const t = s.width.byTertile[k]?.error;
      return t ? `${String(t.mean)} [${String(t.lo)}, ${String(t.hi)}]` : "—";
    };
    out.push(
      `| ${s.split} | ${s.decision} | ${String(s.width.n)} | ${n(s.width.widestMinusNarrowest)} | ${ci(s.width.widestMinusNarrowestCi)} | ${b(0)} | ${b(1)} | ${b(2)} |`,
    );
  }
  out.push(
    "",
    "## EV coverage",
    "",
    r.ev.note
      ? `${r.ev.note.charAt(0).toUpperCase()}${r.ev.note.slice(1)}: not measured, and not evidence either way.`
      : `${String(r.ev.n)} settled entries; z = ${n(r.ev.z)} (inside ±1.96: ${String(r.ev.inside95)}).`,
    "",
    "## Labels with all sources on",
    "",
    `Slate at ${new Date(r.labels.asOf).toISOString()}: ${String(r.labels.games)} games in the next seven days, ${String(r.labels.contracts)} mapped winner contracts (${String(r.labels.awaitingReview)} more awaiting mapping review, not evaluated), ${String(r.labels.evaluated)} evaluated. ${String(r.labels.labelsChanged)} labels changed (the consensus is labelled "no approved signal" either way).`,
    "",
    ...(r.labels.notEvaluable.length
      ? [
          "| Not evaluable: reason | Contracts |",
          "| --- | --- |",
          ...r.labels.notEvaluable.map((x) => `| ${x.reason} | ${String(x.n)} |`),
          "",
        ]
      : []),
    "| Interval verdict: estimation only → all sources | Contracts |",
    "| --- | --- |",
    ...r.labels.verdictMoves.map((m) => `| ${m.move} | ${String(m.n)} |`),
    "",
  );
  return out.join("\n");
}
