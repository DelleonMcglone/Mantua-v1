/**
 * Task 008 — the held-out comparison sets of one decision time: the 2025
 * fold (never used for any choice), the pooled 2023–2025 folds, and 2025
 * against the decision-time market (the Odds API consensus) when it is
 * available. Each set scores the gated synthesis, the market, the four
 * other methods with the nine walk-forward candidates admitted (gate off,
 * diagnostic only) and the best single model, plus the evidence flags of
 * gate-off shrunk stacking.
 */

import type { DecisionMode } from "../lib/adjust/qb-adjust.ts";
import { applyFolds, shrunkFlags } from "../lib/synthesis/apply.ts";
import { heldOut, type Entrant, type HeldOut } from "../lib/synthesis/held-out.ts";
import type { Fold } from "../lib/synthesis/nested.ts";
import type { Study } from "../lib/synthesis/study.ts";
import type { MethodName, SynthRow } from "../lib/synthesis/types.ts";
import type { Built } from "./evidence-shared.ts";

export interface SetsInput {
  built: Built;
  mode: DecisionMode;
  decision: string;
  /** Closing-line rows and, for 2025, decision-time rows (null when unavailable). */
  rows: readonly SynthRow[];
  decisionRows: readonly SynthRow[] | null;
  models: readonly string[];
  eligible: readonly string[];
  study: Study;
  gated: readonly Fold[];
  tests: readonly number[];
  final: number;
  opts: { seed: number; resamples: number };
}

const DIAGNOSTIC: readonly MethodName[] = [
  "recalibrated market",
  "equal weights",
  "unregularized stacking",
  "shrunk stacking",
];

function one(
  i: SetsInput,
  label: string,
  rows: readonly SynthRow[],
  marketName: string,
  extra: Entrant[],
): HeldOut {
  const seasons = [...new Set(rows.map((r) => r.season))].sort((a, b) => a - b);
  const market = new Map(
    rows.flatMap((r) => (r.market !== null ? [[r.gameId, r.market] as const] : [])),
  );
  const fold = (m: string, folds: readonly Fold[]) => (s: number) =>
    folds.find((f) => f.method === m && f.test === s);
  const gatedMethod = i.gated[0]?.method ?? "market only";
  const best = (s: number) => i.study.best.get(s) ?? "";
  const entrants: Entrant[] = [
    {
      name: "synthesis (gate applied)",
      kind: "synthesis",
      version: gatedMethod,
      preds: applyFolds(rows, fold(gatedMethod, i.gated), i.eligible),
    },
    { name: marketName, kind: "market", version: "consensus", preds: market },
    ...DIAGNOSTIC.map((m) => ({
      name: `${m} (nine admitted, gate off)`,
      kind: "diagnostic",
      version: m,
      preds: applyFolds(rows, fold(m, i.study.folds), m === "recalibrated market" ? [] : i.models),
    })),
    {
      name: "best single model",
      kind: "model",
      version: seasons.map((s) => `${String(s)}: ${best(s)}`).join("; "),
      preds: new Map(
        rows.flatMap((r) => {
          const p = r.forecasts[best(r.season)]?.p;
          return p === undefined ? [] : [[r.gameId, p] as const];
        }),
      ),
    },
    ...extra,
  ];
  return heldOut({
    label,
    decision: i.decision,
    seasons,
    featureRows: i.built.forecasts[i.mode].rows,
    market,
    marketName,
    base: i.built.base,
    entrants,
    best: "best single model",
    flags: shrunkFlags(rows, i.study, i.models),
    opts: i.opts,
  });
}

export function buildSets(i: SetsInput): HeldOut[] {
  const of = (seasons: readonly number[]) => i.rows.filter((r) => seasons.includes(r.season));
  const close = "market (closing line)";
  const sets = [
    one(i, `${String(i.final)} (held out, never used for a choice)`, of([i.final]), close, []),
    one(
      i,
      `${String(i.tests[0])}–${String(i.final)} pooled (nested folds)`,
      of(i.tests),
      close,
      [],
    ),
  ];
  if (i.decisionRows) {
    const closing = new Map(
      of([i.final]).flatMap((r) => (r.market !== null ? [[r.gameId, r.market] as const] : [])),
    );
    sets.push(
      one(
        i,
        `${String(i.final)}, decision-time market (Odds API consensus)`,
        i.decisionRows,
        "market (decision-time consensus)",
        [{ name: close, kind: "market", version: "nflverse", preds: closing }],
      ),
    );
  }
  return sets;
}
