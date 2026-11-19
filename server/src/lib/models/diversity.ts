/**
 * Task 005 — how different the models' mistakes are.
 *
 * Error correlation: Pearson correlation of residuals (p − y) between every
 * pair of forecasters, the market included, on the games all of them
 * forecast. Residuals share the outcome's noise, so any two decent models
 * correlate highly; the second matrix — correlation of each model's
 * disagreement with the market (its log-odds minus the market's) — is the
 * one that says whether two models carry the same view. Pairs whose
 * disagreements correlate at or above `REDUNDANT` are flagged: one likely
 * adds nothing beyond the other. Pure.
 */

export const REDUNDANT = 0.9;

export interface Matrix {
  names: string[];
  n: number;
  r: number[][];
}

export function pearson(a: readonly number[], b: readonly number[]): number {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i += 1) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
}

const common = (series: ReadonlyMap<string, ReadonlyMap<string, number>>): string[] => {
  const maps = [...series.values()];
  return [...(maps[0]?.keys() ?? [])].filter((id) => maps.every((m) => m.has(id))).sort();
};

const build = (
  series: ReadonlyMap<string, ReadonlyMap<string, number>>,
  value: (name: string, id: string) => number,
): Matrix => {
  const names = [...series.keys()];
  const ids = common(series);
  const cols = names.map((n) => ids.map((id) => value(n, id)));
  return { names, n: ids.length, r: cols.map((a) => cols.map((b) => pearson(a, b))) };
};

/** Residual correlation; `outcomes` must cover every common game. */
export function errorCorrelation(
  series: ReadonlyMap<string, ReadonlyMap<string, number>>,
  outcomes: ReadonlyMap<string, 0 | 1>,
): Matrix {
  return build(series, (n, id) => (series.get(n)?.get(id) ?? 0) - (outcomes.get(id) ?? 0));
}

const lo = (p: number) =>
  Math.log(Math.min(1 - 1e-4, Math.max(1e-4, p)) / (1 - Math.min(1 - 1e-4, Math.max(1e-4, p))));

/** Correlation of disagreements with the market (log-odds); the market is excluded from `series`. */
export function disagreementCorrelation(
  series: ReadonlyMap<string, ReadonlyMap<string, number>>,
  market: ReadonlyMap<string, number>,
): Matrix {
  const withMarket = new Map([...series, ["__market", market]]);
  const ids = new Set(common(withMarket));
  const trimmed = new Map(
    [...series].map(([k, m]) => [k, new Map([...m].filter(([id]) => ids.has(id)))]),
  );
  return build(trimmed, (n, id) => lo(series.get(n)?.get(id) ?? 0.5) - lo(market.get(id) ?? 0.5));
}

export function redundantPairs(m: Matrix, threshold = REDUNDANT): [string, string, number][] {
  const out: [string, string, number][] = [];
  for (let i = 0; i < m.names.length; i += 1)
    for (let j = i + 1; j < m.names.length; j += 1)
      if (m.r[i][j] >= threshold) out.push([m.names[i], m.names[j], m.r[i][j]]);
  return out;
}
