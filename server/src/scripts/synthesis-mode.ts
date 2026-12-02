/**
 * Task 008 — everything the evaluation computes at one decision time: the
 * gate, the method study (the nine walk-forward candidates admitted, gate
 * off, diagnostic only), the gated synthesis per fold, the production
 * version and the held-out comparison sets.
 */

import type { DecisionMode } from "../lib/adjust/qb-adjust.ts";
import { inclusionGate, type VerdictLine } from "../lib/synthesis/gate.ts";
import type { HeldOut } from "../lib/synthesis/held-out.ts";
import { nestedWalkForward, type Fold } from "../lib/synthesis/nested.ts";
import { productionVersion } from "../lib/synthesis/production.ts";
import { runStudy, type Study } from "../lib/synthesis/study.ts";
import type { Gate, SynthesisVersion } from "../lib/synthesis/types.ts";
import { LABEL, type Built } from "./evidence-shared.ts";
import { candidatesOf, synthRows, TASK_003_SELECTED_THROUGH } from "./synthesis-data.ts";
import { buildSets } from "./synthesis-sets.ts";

export const OOS = [2021, 2022, 2023, 2024, 2025];
export const TESTS = [2023, 2024, 2025];
export const SELECTION = [2023, 2024];
export const FINAL = 2025;
export const SERVED = 2026;

export interface ModeInput {
  built: Built;
  mode: DecisionMode;
  lines: readonly VerdictLine[];
  reportId: string;
  /** game id → 2025 decision-time consensus, or null when unavailable. */
  decisionMarket: ReadonlyMap<string, number> | null;
  opts: { seed: number; resamples: number; bootResamples: number };
}

export interface ModeResult {
  decision: string;
  gate: Gate;
  /** The candidates the method study admitted, and why the others were left out. */
  studyModels: string[];
  study: Study;
  gated: Fold[];
  production: Omit<SynthesisVersion, "id">;
  sets: HeldOut[];
}

export function evaluateMode(i: ModeInput): ModeResult {
  const decision = LABEL[i.mode];
  const rows = synthRows(i.built, i.mode);
  const candidates = candidatesOf(i.built, i.mode);
  const gate = inclusionGate(i.lines, candidates, decision, i.reportId);
  const models = candidates.filter((m) => !(m in TASK_003_SELECTED_THROUGH));
  const study = runStudy(rows, models, { tests: TESTS, selection: SELECTION, ...i.opts });
  const gatedMethod = gate.eligible.length ? study.choice.chosen : "market only";
  const gated = nestedWalkForward(rows, gate.eligible, TESTS, [gatedMethod]);
  const production = productionVersion({
    rows,
    gate,
    method: study.choice.chosen,
    trainSeasons: OOS,
    served: SERVED,
    market:
      "fitted on the nflverse closing line; applied live to the Odds API consensus at the decision time",
    seed: i.opts.seed,
    resamples: i.opts.bootResamples,
  });
  const decisionRows = i.decisionMarket
    ? synthRows(i.built, i.mode, i.decisionMarket).filter((r) => r.season === FINAL)
    : null;
  const sets = buildSets({
    built: i.built,
    mode: i.mode,
    decision,
    rows: rows.filter((r) => TESTS.includes(r.season)),
    decisionRows,
    models,
    eligible: gate.eligible,
    study,
    gated,
    tests: TESTS,
    final: FINAL,
    opts: i.opts,
  });
  return { decision, gate, studyModels: models, study, gated, production, sets };
}
