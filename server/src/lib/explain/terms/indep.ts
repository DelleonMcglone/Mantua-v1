/**
 * Task 009 — terms of the three independent models (Task 005), from each
 * fold's fitted configuration (`WalkForward.folds[].fitted`) and that
 * configuration's candidate rows, rebuilt with the model's own exported
 * row builders. Margin-rating's margin is split exactly into the rating
 * difference (the same `marginAt` solve with the game marked neutral) and
 * the home edge (the rest); the link's slope multiplies both.
 */

import type { BenchGame } from "../../benchmark/forecaster.ts";
import type { Candidate, WalkForward } from "../../models/fit-select.ts";
import { marginAt, MARGIN_GRID } from "../../models/margin-rating.ts";
import type { ModelTerms } from "../vocabulary.ts";
import { INDEP_FACTOR } from "./inputs.ts";
import { linearTerms, mapped } from "./linear.ts";

const marginKey = (p: (typeof MARGIN_GRID)[number]) =>
  `margin:hl${String(p.halfLifeWeeks)}:pw${String(p.prevWeight)}:l${String(p.lambda)}`;

/**
 * @param wf the model's walk-forward result
 * @param candidates its candidate rows (the same builders the run used)
 * @param games every game (margin-rating re-solves with the game neutral)
 * @param offsetMs the decision time's offset before kickoff
 */
export function indepTerms(
  name: string,
  wf: WalkForward,
  candidates: readonly Candidate[],
  games: readonly BenchGame[],
  offsetMs: number,
): Map<string, ModelTerms> {
  const out = new Map<string, ModelTerms>();
  const byId = new Map(games.map((g) => [g.gameId, g]));
  for (const fold of wf.folds) {
    const f = fold.fitted;
    if (!f) continue;
    const cand = candidates.find((c) => c.key === f.key);
    if (!cand) throw new Error(`${name}: no candidate ${f.key}`);
    const mp = MARGIN_GRID.find((p) => marginKey(p) === f.key);
    for (const r of cand.rows.filter((x) => x.season === fold.test)) {
      const p = wf.predictions.get(r.gameId);
      if (p === undefined) continue;
      if (!mp) {
        out.set(r.gameId, linearTerms(name, f.columns, f.beta, r.x, mapped(INDEP_FACTOR), p));
        continue;
      }
      const g = byId.get(r.gameId);
      if (!g) continue;
      const diff = marginAt(games, { ...g, neutral: true }, g.kickoffMs - offsetMs, mp) ?? 0;
      const slope = f.beta[f.columns.indexOf("margin")];
      out.set(r.gameId, {
        model: name,
        logit: linearTerms(name, [], [], {}, mapped(INDEP_FACTOR), p).logit,
        terms: [
          {
            factor: "other",
            source: `${name}:link intercept`,
            value: f.beta[f.columns.indexOf("const")],
          },
          { factor: "team strength", source: `${name}:rating difference`, value: slope * diff },
          { factor: "home field", source: `${name}:home edge`, value: slope * (r.x.margin - diff) },
        ],
      });
    }
  }
  return out;
}
