/**
 * Task 009 — the evaluation report in Markdown, from the stored run only:
 * the attribution checks (sums and reconstruction per model), the label
 * counts per case set, the out-of-sample track record (every "any" cell,
 * then every judged cell), the faithfulness result, the advice counts and
 * example summaries. Pure.
 */

import { mci, table } from "../calibration/md-kit.ts";
import type { Explanation } from "./explain.ts";
import type { Cell } from "./track-record.ts";

export interface ExplainRun {
  schema: string;
  runId: string;
  createdAt: string;
  version: string;
  synthesis: Record<string, string>;
  opts: { seed: number; resamples: number; minGames: number };
  snapshots: string;
  checks: { model: string; gaps: number; maxSumError: number; maxReconstruction: number }[];
  labels: Record<string, Record<string, number>>;
  inSampleLeftOut: number;
  recordRows: number;
  cells: Cell[];
  summaries: number;
  unfaithful: string[];
  advice: Record<string, number>;
  examples: Explanation[];
}

const e = (x: number) => x.toExponential(1);

function cellRows(cells: readonly Cell[]): string[][] {
  return cells.map((c) => [
    c.decision,
    c.category,
    c.dominant,
    String(c.n),
    mci(c.lossDiff),
    c.clvN ? `${mci(c.clv)} (${String(c.clvN)})` : "—",
    c.judgement,
  ]);
}

export function reportMd(r: ExplainRun): string {
  const worstSum = Math.max(...r.checks.map((c) => c.maxSumError));
  const worstRec = Math.max(...r.checks.map((c) => c.maxReconstruction));
  const cats = [...new Set(Object.values(r.labels).flatMap((x) => Object.keys(x)))];
  const order = (a: Cell, b: Cell) =>
    a.decision.localeCompare(b.decision) || a.category.localeCompare(b.category) || b.n - a.n;
  const any = r.cells.filter((c) => c.dominant === "any").sort(order);
  const judged = r.cells
    .filter((c) => c.dominant !== "any" && c.judgement !== "too few to judge")
    .sort(order);
  const small = r.cells.filter(
    (c) => c.dominant !== "any" && c.judgement === "too few to judge",
  ).length;
  const header = [
    "Decision",
    "Category",
    "Dominant source",
    "n",
    "Model − market log loss [95% CI]",
    "CLV toward the model [95% CI] (n)",
    "Judgement",
  ];
  return [
    `# Task 009 — disagreement explanations, evaluation (${r.runId})`,
    `Explanation version \`${r.version}\`, synthesis versions ${Object.entries(r.synthesis)
      .map(([d, id]) => `\`${id}\` (${d})`)
      .join(
        ", ",
      )}. Seed ${String(r.opts.seed)}, ${String(r.opts.resamples)} bootstrap resamples, cells under ${String(r.opts.minGames)} games marked too few to judge. Snapshots: ${r.snapshots}.`,
    "## The answer",
    [
      `- **Attribution sums:** the worst |Σ factor differences + residual − gap| over every model and case is ${e(worstSum)} log-odds; the worst model reconstruction residual is ${e(worstRec)}.`,
      `- **Faithfulness:** ${String(r.unfaithful.length)} of ${String(r.summaries)} summaries (2025 cases) have a sentence or value that does not trace to the structured output.`,
      `- **Track record:** ${String(r.recordRows)} out-of-sample labelled disagreements; ${String(r.inSampleLeftOut)} (model, game) pairs were left out as in-sample (Task 003 versions whose weights were selected on those seasons).`,
      `- **Advice on 2025 cases:** ${Object.entries(r.advice)
        .map(([k, v]) => `${k} ${String(v)}`)
        .join(", ")}.`,
    ].join("\n"),
    "## Attribution checks",
    table(
      ["Model", "Gaps", "Max sum error", "Max reconstruction residual"],
      r.checks.map((c) => [c.model, String(c.gaps), e(c.maxSumError), e(c.maxReconstruction)]),
    ),
    "## Labels per case set",
    table(
      ["Case set", ...cats],
      Object.entries(r.labels).map(([s, x]) => [s, ...cats.map((c) => String(x[c] ?? 0))]),
    ),
    "## Track record (out-of-sample)",
    "Every category over all dominant sources:",
    table(header, cellRows(any)),
    `Every cell with at least ${String(r.opts.minGames)} games (${String(small)} smaller cells are marked too few to judge and omitted here; all are in run.json):`,
    table(header, cellRows(judged)),
    "## Example summaries",
    ...r.examples.map((x) => `- \`${x.gameId}\`, ${x.decision}: ${x.summary}`),
    "## Hand check",
    "See [hand-check.md](hand-check.md).",
    r.unfaithful.length
      ? `## Unfaithful summaries\n\n${r.unfaithful
          .slice(0, 20)
          .map((u) => `- ${u}`)
          .join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
