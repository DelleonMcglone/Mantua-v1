/**
 * Task 002 (D-153) — out-of-sample discipline, declared and enforced.
 *
 * The caller names the seasons a model was fitted on and the seasons it is
 * judged on; they must be disjoint and the test set non-empty. The harness
 * asks `assertOutOfSample` before scoring any game, so a training-season
 * result can never be printed as held-out. `walkForwardSplits` is the
 * fit-through-N, test-on-N+1 schedule. Pure.
 */

export interface Split {
  trainSeasons: number[];
  testSeasons: number[];
}

export function declareSplit(train: readonly number[], test: readonly number[]): Split {
  if (test.length === 0) throw new Error("declareSplit: at least one test season is required");
  const overlap = train.filter((s) => test.includes(s));
  if (overlap.length > 0) {
    throw new Error(`declareSplit: train and test overlap on ${overlap.join(", ")}`);
  }
  return {
    trainSeasons: [...train].sort((a, b) => a - b),
    testSeasons: [...test].sort((a, b) => a - b),
  };
}

/** Throws unless `season` is a declared test season. */
export function assertOutOfSample(split: Split, season: number): void {
  if (split.trainSeasons.includes(season)) {
    throw new Error(
      `season ${String(season)} is in-sample (a training season); refusing to report it as out-of-sample`,
    );
  }
  if (!split.testSeasons.includes(season)) {
    throw new Error(`season ${String(season)} is not declared in the split`);
  }
}

/** Growing-window splits: train on everything before each test season. */
export function walkForwardSplits(seasons: readonly number[], minTrain = 1): Split[] {
  const s = [...seasons].sort((a, b) => a - b);
  const out: Split[] = [];
  for (let i = minTrain; i < s.length; i += 1) {
    out.push({ trainSeasons: s.slice(0, i), testSeasons: [s[i]] });
  }
  return out;
}
