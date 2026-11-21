/**
 * Task 010 — Task 009's classification of each candidate's largest
 * disagreements with production: the season's terms are rebuilt for every
 * model with a term builder, and for each of those games the candidate's
 * and production's gaps to the decision-time market are classified (labels
 * and dominant source). Shadow Elo and the synthesis have no factor terms,
 * so they are listed without labels. Returns a Markdown section.
 */

import { OFFSET_MS } from "../lib/adjust/features.ts";
import { table } from "../lib/calibration/md-kit.ts";
import { MODEL_INPUTS } from "../lib/explain/terms/inputs.ts";
import { DEV_PLAN } from "../lib/models/model-series.ts";
import { DECISIONS, type ShadowEvaluation } from "../lib/lifecycle/shadow-run.ts";
import { buildTerms } from "./explain-build.ts";
import { casesFor, marketFits, type GameCase } from "./explain-sets.ts";
import { loadModelData } from "./models-data.ts";

const T003 = { trainSeasons: [2020, 2021, 2022], calibrationSeasons: [2023, 2024] };

const labelsOf = (c: GameCase | undefined, model: string) => {
  const m = c?.models.find((x) => x.model === model);
  if (!m) return "no terms";
  if (!m.classification.material) return "not material";
  const dom = m.classification.dominant;
  return `${m.classification.labels.map((l) => l.category).join(", ")}${dom ? ` (${dom.source} ${String(Math.round(dom.share * 100))}%)` : ""}`;
};

export async function explainTop(
  dir: string,
  season: number,
  e: ShadowEvaluation,
  market: Record<"report" | "inactives", ReadonlyMap<string, number>>,
): Promise<string> {
  const prod = e.production?.model ?? null;
  const rows: string[][] = [];
  const data = await loadModelData(dir, season);
  for (const d of DECISIONS) {
    const top = e.candidates.flatMap((c) =>
      c.decisions
        .filter((x) => x.decision === d.label)
        .flatMap((x) => x.disagreement.top.map((t) => ({ model: c.model, ...t }))),
    );
    if (!top.length) continue;
    const ids = new Set(top.map((t) => t.gameId));
    const b = await buildTerms(data, d.key, [season], DEV_PLAN, T003);
    const cases = casesFor({
      set: "shadow",
      decision: d.label,
      ctx: data.ctx,
      rows: b.series.rows.filter((r) => ids.has(r.gameId)),
      terms: b.terms,
      seasons: [season],
      market: market[d.key],
      fits: marketFits(b.series.rows, data.closing, [season], 2016),
      checkUnconfirmedAtMs: d.key === "report" ? OFFSET_MS.report : null,
      asOfOffsetMs: OFFSET_MS[d.key],
      modelOffsetMs: OFFSET_MS[d.key],
    });
    for (const t of top) {
      const c = cases.find((x) => x.gameId === t.gameId);
      rows.push([
        d.label,
        t.model,
        t.gameId,
        t.diff.toFixed(2),
        t.model in MODEL_INPUTS ? labelsOf(c, t.model) : "no factor terms for this model",
        prod ? labelsOf(c, prod) : "—",
      ]);
    }
  }
  if (!rows.length) return "";
  return [
    "## Largest disagreements, classified (Task 009)",
    table(
      [
        "Decision",
        "Candidate",
        "Game",
        "Δ vs production (log-odds)",
        "Candidate vs market",
        "Production vs market",
      ],
      rows,
    ),
  ].join("\n\n");
}
