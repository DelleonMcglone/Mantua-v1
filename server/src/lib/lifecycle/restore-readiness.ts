/**
 * D-179 — the rule on lifting the kill switch. The owner, 2026-11-29: the
 * estimator comes back only if it "balances the ratings": before, it rated
 * heavy favourites too low and scored worse than the sportsbook. So a
 * restore is refused unless the model it would put back passes, on its own
 * scored record at both decision times:
 *
 *   1. enough heavy-favourite games to judge (the market's 80%+ band);
 *   2. no bias in that band (the interval of forecast − outcome includes 0,
 *      the definition the promotion criteria already use);
 *   3. a log loss not worse than the sportsbook consensus at the same
 *      decision time (the criteria's "not worse" tolerance).
 *
 * The owner still types the approval: this check only decides whether the
 * command will ask for it. Pure.
 */

import type { MeanCi } from "../calibration/bootstrap.ts";
import { alignLive } from "./aligned.ts";
import { NOT_WORSE } from "./criteria.ts";
import { favouriteBias, favouriteGap, pairedLoss, type Opts } from "./shadow-stats.ts";
import { DECISIONS, type ShadowInput } from "./shadow-types.ts";
import type { ModelRef } from "./types.ts";

/** Scored 80%+ favourites needed at each decision time before the band can be judged. */
export const MIN_FAVOURITE_GAMES = 30;

export interface RestoreCheck {
  name: string;
  pass: boolean;
}

export interface RestoreEvidence {
  decision: string;
  /** Scored games with the model's forecast and the market's. */
  games: number;
  /** Of those, games the market made an 80%+ favourite (either side). */
  favourites: number;
  /** Mean forecast − outcome on those favourites; negative = rated too low. */
  favouriteBias: MeanCi | null;
  /** Model − market log loss, paired; positive = the model scored worse. */
  vsMarket: MeanCi | null;
  /** Reference, not a check: the sportsbook's own forecast − outcome on the
   *  same favourites. When it is as negative as the model's, the favourites
   *  simply won more than anyone priced. */
  marketBias: MeanCi | null;
  /** Reference, not a check: model − sportsbook forecast for those
   *  favourites; negative = the model rates them lower than the sportsbook. */
  belowMarket: MeanCi | null;
  checks: RestoreCheck[];
}

export interface RestoreReadiness {
  model: ModelRef;
  ready: boolean;
  byDecision: RestoreEvidence[];
}

export type RestoreInput = Pick<ShadowInput, "forecasts" | "outcomes" | "market" | "close"> & {
  opts: Opts;
};

/**
 * @param i the live forecasts, outcomes and the market at each decision time
 * @param model the model a restore would put back in production
 * @returns the evidence and whether every check holds at both decision times
 */
export function restoreReadiness(i: RestoreInput, model: ModelRef): RestoreReadiness {
  const byDecision = DECISIONS.map((d): RestoreEvidence => {
    const rows = alignLive(
      i.forecasts,
      i.outcomes,
      model,
      null,
      d.key,
      i.market[d.key],
      i.close,
    ).filter((r) => r.y !== null && r.cand !== null && r.market !== null);
    const favourites = rows.filter(
      (r) => r.market !== null && (r.market >= 0.8 || r.market <= 0.2),
    ).length;
    const bias = favouriteBias(rows, "cand", i.opts);
    const vsMarket = pairedLoss(rows, "cand", "market", i.opts);
    const marketBias = favouriteBias(
      rows.map((r) => ({ ...r, cand: r.market })),
      "cand",
      i.opts,
    );
    const belowMarket = favouriteGap(rows, "cand", i.opts);
    return {
      decision: d.label,
      games: rows.length,
      favourites,
      favouriteBias: bias,
      vsMarket,
      marketBias,
      belowMarket,
      checks: [
        {
          name: `at least ${String(MIN_FAVOURITE_GAMES)} scored games the market made an 80%+ favourite`,
          pass: favourites >= MIN_FAVOURITE_GAMES,
        },
        {
          name: "heavy favourites rated neither too low nor too high (bias interval includes 0)",
          pass: bias !== null && bias.lo <= 0 && bias.hi >= 0,
        },
        {
          name: `log loss not worse than the sportsbook consensus (difference at most +${String(NOT_WORSE)})`,
          pass: vsMarket !== null && vsMarket.mean <= NOT_WORSE,
        },
      ],
    };
  });
  return {
    model,
    ready: byDecision.every((e) => e.checks.every((c) => c.pass)),
    byDecision,
  };
}

const num = (v: number, digits: number): string => (v >= 0 ? "+" : "") + v.toFixed(digits);
const ci = (m: MeanCi | null, digits: number): string =>
  m ? `${num(m.mean, digits)} [${num(m.lo, digits)}, ${num(m.hi, digits)}]` : "no data";

/**
 * @param r a readiness result
 * @param comparison true for a shadow model shown beside the one a restore
 *   would put back: the same evidence, but a restore never serves it
 * @returns the evidence as plain lines for the terminal
 */
export function readinessText(r: RestoreReadiness, comparison = false): string {
  const lines = [
    comparison
      ? `For comparison only, shadow model ${r.model.model}@${r.model.version} (a restore does not serve it): ${r.ready ? "would pass" : "would not pass"}`
      : `Restore check for ${r.model.model}@${r.model.version} (D-179): ${r.ready ? "READY" : "NOT READY"}`,
  ];
  for (const e of r.byDecision) {
    lines.push(
      `  ${e.decision}: ${String(e.games)} scored games, ${String(e.favourites)} heavy favourites`,
      `    favourite bias (forecast − outcome): ${ci(e.favouriteBias, 3)}`,
      `      the sportsbook on the same games, for reference: ${ci(e.marketBias, 3)}`,
      `      model minus sportsbook on those favourites, for reference: ${ci(e.belowMarket, 3)}`,
      `    log loss against the sportsbook (model − market): ${ci(e.vsMarket, 4)}`,
      ...e.checks.map((c) => `    ${c.pass ? "pass" : "FAIL"}  ${c.name}`),
    );
  }
  return lines.join("\n");
}
