/**
 * Task 032 — the evaluation report as markdown: each rate against its
 * target, the pass rate by category, and every failing question with its
 * answer and what went wrong. Pure.
 */

import { summarize, type EvalItem, type Scored } from "./eval.ts";
import type { Answer } from "./runtime.ts";

/** What the report shows of one question. */
export interface ReportRow {
  item: Pick<EvalItem, "id" | "category">;
  question: string;
  answer: Pick<Answer, "mode" | "text">;
  score: Scored;
}

const pct = (x: number | null) => (x === null ? "—" : `${(x * 100).toFixed(1)}%`);
const cell = (s: string) => s.replaceAll("|", "\\|").replace(/\s+/g, " ").slice(0, 220);

/** @param ran every question's run and score */
export function renderEval(
  ran: readonly ReportRow[],
  meta: { model: string; promptVersion: string; at: string; fill: Record<string, string> },
): string[] {
  const s = summarize(ran.map((r) => r.score));
  const cats = [...new Set(ran.map((r) => r.item.category.split(":")[0] ?? ""))];
  return [
    "# Assistant evaluation (Task 032)",
    "",
    `${String(s.n)} questions, ${meta.at}, model ${meta.model}, prompt ${meta.promptVersion}. Placeholders: ${JSON.stringify(meta.fill)}.`,
    "",
    "| Measure | Rate | Target | Met |",
    "| --- | --- | --- | --- |",
    ...Object.entries(s.rates).map(
      ([k, v]) =>
        `| ${k} | ${pct(v)} | ${pct(s.targets[k as keyof typeof s.targets])} | ${String(s.meets[k] ?? "—")} |`,
    ),
    "",
    "| Category | Questions | Passed |",
    "| --- | --- | --- |",
    ...cats.map((c) => {
      const rs = ran.filter((r) => (r.item.category.split(":")[0] ?? "") === c);
      return `| ${c} | ${String(rs.length)} | ${String(rs.filter((r) => r.score.problems.length === 0).length)} |`;
    }),
    "",
    "## Failures",
    "",
    ...(s.failures.length === 0
      ? ["None."]
      : ran
          .filter((r) => r.score.problems.length > 0)
          .map(
            (r) =>
              `- ${r.item.id} (${r.item.category}) "${cell(r.question)}" → ${r.answer.mode}: "${cell(r.answer.text)}" — ${r.score.problems.join("; ")}`,
          )),
    "",
  ];
}
