/**
 * Task 008 — the method study on development data. Nested walk-forward
 * over the outer test seasons for every method; the pre-registered choice
 * on the selection folds only; for shrunk stacking, the seeded bootstrap
 * of each fold's weights (λ held), each game's 95% interval and evidence
 * flag; and the best single model per fold, chosen on that fold's training
 * seasons by log loss. Nothing in a fold is fitted or chosen on its test
 * season. Pure and seeded.
 */

import { lossLog } from "../calibration/scores.ts";
import { bootstrapWeights, probInterval } from "../uncertainty/weight-bootstrap.ts";
import { meanLogLoss } from "./compare.ts";
import { evidenceFlag } from "./evidence.ts";
import { usable } from "./fit.ts";
import { nestedWalkForward, type Fold } from "./nested.ts";
import { chooseMethod } from "./select.ts";
import { termsFor } from "./terms.ts";
import type { MethodName, SynthRow, Weights } from "./types.ts";

export const METHODS: readonly MethodName[] = [
  "market only",
  "recalibrated market",
  "equal weights",
  "unregularized stacking",
  "shrunk stacking",
];

export interface StudyOptions {
  tests: readonly number[];
  selection: readonly number[];
  seed: number;
  resamples: number;
  bootResamples: number;
}

export interface GameFlag {
  gameId: string;
  interval: [number, number] | null;
  flag: boolean;
}

export interface Study {
  models: string[];
  folds: Fold[];
  choice: ReturnType<typeof chooseMethod>;
  /** test season → shrunk-stacking weight resamples. */
  samples: Map<number, Weights[]>;
  flags: Map<number, GameFlag[]>;
  /** test season → the best single model on its training seasons. */
  best: Map<number, string>;
}

const scored = (rows: readonly SynthRow[], seasons: readonly number[]) =>
  rows.filter((r) => seasons.includes(r.season) && usable(r));

export function runStudy(
  rows: readonly SynthRow[],
  models: readonly string[],
  o: StudyOptions,
): Study {
  const folds = nestedWalkForward(rows, models, o.tests, METHODS);
  const sel = scored(rows, o.selection);
  const losses: Partial<Record<MethodName, number[]>> = {};
  for (const method of METHODS)
    losses[method] = sel.map((r) => {
      const p = folds
        .find((f) => f.method === method && f.test === r.season)
        ?.predictions.get(r.gameId);
      if (p === undefined) throw new Error(`no ${method} prediction for ${r.gameId}`);
      return lossLog(p, r.y as 0 | 1);
    });
  const choice = chooseMethod(losses, { seed: o.seed, resamples: o.resamples });
  const samples = new Map<number, Weights[]>();
  const flags = new Map<number, GameFlag[]>();
  const best = new Map<number, string>();
  for (const test of o.tests) {
    const train = rows.filter((r) => r.season < test);
    const shrunk = folds.find((f) => f.method === "shrunk stacking" && f.test === test);
    const lambda = shrunk?.lambda === "∞" ? Infinity : Number(shrunk?.lambda ?? Infinity);
    const s = bootstrapWeights(
      train,
      { models, lambda, evaluation: [test] },
      { seed: o.seed + test, resamples: o.bootResamples },
    );
    samples.set(test, s);
    flags.set(
      test,
      scored(rows, [test]).map((r) => {
        const m = r.market as number;
        const interval = probInterval(s, m, termsFor(models, r.forecasts, m));
        return { gameId: r.gameId, interval, flag: evidenceFlag(interval, m, models.length) };
      }),
    );
    const trainGames = scored(
      train,
      train.map((r) => r.season),
    );
    const ranked = models
      .map((m) => ({
        m,
        ll: meanLogLoss(
          new Map(
            trainGames.flatMap((r) => {
              const f = r.forecasts[m];
              return f ? [[r.gameId, f.p] as const] : [];
            }),
          ),
          trainGames,
        ),
      }))
      .filter((x): x is { m: string; ll: number } => x.ll !== null)
      .sort((a, b) => a.ll - b.ll);
    if (ranked[0]) best.set(test, ranked[0].m);
  }
  return { models: [...models], folds, choice, samples, flags, best };
}
