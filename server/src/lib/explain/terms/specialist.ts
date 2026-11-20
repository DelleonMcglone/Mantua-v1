/**
 * Task 009 — terms of the Elo baseline and the four adjusting specialists
 * (Task 005), rebuilt from the run's fitted folds without changing the
 * models: each fold's Elo is re-chosen on its training seasons exactly as
 * the specialists chose it (`chooseElo`), spliced into the feature rows
 * (`withElo`), and the fold's fits give β·x. Elo: intercept (its constant
 * home edge) + β·eloLogit. Specialist: the Elo terms + Σ β_c·x_c.
 */

import type { FeatureRow } from "../../adjust/features.ts";
import { chooseElo, type EloRun } from "../../adjust/elo-tune.ts";
import { withElo } from "../../adjust/walk-forward.ts";
import { trainSeasonsFor } from "../../models/fit-select.ts";
import { SPECIALISTS, type SpecialistRun } from "../../models/specialists.ts";
import type { TrainPlan } from "../../vault/seasons.ts";
import { factorOf, type ModelTerms, type Term } from "../vocabulary.ts";
import { linearTerms } from "./linear.ts";

/** @returns model → game id → terms, for every test season of the run */
export function specialistTerms(
  rows: readonly FeatureRow[],
  runs: readonly EloRun[],
  spec: SpecialistRun,
  plan: TrainPlan,
): Map<string, Map<string, ModelTerms>> {
  const out = new Map<string, Map<string, ModelTerms>>();
  const put = (t: ModelTerms, id: string) => {
    if (!out.has(t.model)) out.set(t.model, new Map());
    out.get(t.model)?.set(id, t);
  };
  for (const fold of spec.folds) {
    const base = fold.fits.elo;
    if (!base) continue;
    const elo = chooseElo(runs, trainSeasonsFor(fold.test, plan));
    for (const r of withElo(rows, elo).filter((x) => x.season === fold.test)) {
      const eloOut = spec.outputs.get("elo")?.get(r.gameId);
      if (!eloOut) continue;
      const factor = (c: string) => (c === "const" ? "home field" : factorOf(c));
      const eloT = linearTerms("elo", base.columns, base.beta, r.x, factor, eloOut.p);
      put(eloT, r.gameId);
      for (const name of Object.keys(SPECIALISTS)) {
        const fit = fold.fits[name];
        const o = spec.outputs.get(name)?.get(r.gameId);
        if (!fit || !o) continue;
        const baseline: Term[] = eloT.terms.map((t) => ({
          ...t,
          source: `${name}:baseline:${t.source}`,
        }));
        put(linearTerms(name, fit.columns, fit.beta, r.x, factorOf, o.p, baseline), r.gameId);
      }
    }
  }
  return out;
}
