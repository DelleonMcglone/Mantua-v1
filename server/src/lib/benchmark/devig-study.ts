/**
 * EXP-036 — de-vig method comparison (docs/experiments/exp-036-devig-preregistration.md).
 *
 * For each game and forecast time (kickoff − 24 h, kickoff − 1 h) take the
 * latest snapshot at or before the time (no more than 3 h old), de-vig
 * each book's two prices by every method, take the median across books
 * (the production aggregate), and score against the result. The four
 * confirmatory tests compare additive and power with proportional on mean
 * per-game log loss, with a week-clustered bootstrap and Holm.
 *
 * Research only: nothing in the production consensus imports this file.
 * Pure; the loader is `scripts/devig-study.ts`.
 */
import { seededRandom } from "../calibration/random.ts";
import { holm } from "../evidence/fwer.ts";
import { americanToImplied } from "../odds/convert.ts";
import { aggregateConsensus } from "../odds/consensus.ts";
import {
  deVigEvery,
  RESEARCH_DE_VIG_METHODS,
  type ResearchDeVigMethod,
} from "../odds/devig-extra.ts";

export const STUDY_SEED = 20261218;
export const STUDY_RESAMPLES = 2000;
export const MAX_SNAPSHOT_AGE_MS = 3 * 3_600_000;
export const FORECAST_TIMES = { t24: 24 * 3_600_000, t1: 3_600_000 } as const;
export type ForecastTime = keyof typeof FORECAST_TIMES;

/** The pre-registered family, in order H1..H4. */
export const HYPOTHESES = [
  { id: "H1", method: "additive", time: "t1" },
  { id: "H2", method: "additive", time: "t24" },
  { id: "H3", method: "power", time: "t1" },
  { id: "H4", method: "power", time: "t24" },
] as const satisfies readonly { id: string; method: ResearchDeVigMethod; time: ForecastTime }[];

const CLIP = 1e-6;

/** One book's moneyline in one snapshot, canonical home first. */
export interface BookPriceRow {
  asOfMs: number;
  book: string;
  homePrice: number;
  awayPrice: number;
}

export interface StudyGame {
  gameId: string;
  kickoffMs: number;
  /** Cluster key: one NFL week (postseason rounds count as weeks). */
  week: string;
  homeScore: number;
  awayScore: number;
  rows: readonly BookPriceRow[];
}

export interface Exclusions {
  ties: number;
  noSnapshot: Record<ForecastTime, number>;
  staleSnapshot: Record<ForecastTime, number>;
  noUsableBook: Record<ForecastTime, number>;
  /** Book quotes dropped: bad price or no margin (Σπ ≤ 1). */
  badBookQuotes: Record<ForecastTime, number>;
}

/** One game scored at one time: the consensus home probability per method. */
export interface ScoredGame {
  gameId: string;
  week: string;
  time: ForecastTime;
  y: 0 | 1;
  books: number;
  p: Record<ResearchDeVigMethod, number>;
  /** Per-book probabilities, for the book-level description. */
  perBook: { book: string; p: Record<ResearchDeVigMethod, number> }[];
}

export const logLoss = (p: number, y: 0 | 1): number => {
  const q = Math.min(1 - CLIP, Math.max(CLIP, p));
  return -(y === 1 ? Math.log(q) : Math.log(1 - q));
};
export const brier = (p: number, y: 0 | 1): number => (p - y) ** 2;

/** The latest snapshot time at or before `atMs`, or null. */
export function latestAtOrBefore(rows: readonly BookPriceRow[], atMs: number): number | null {
  let best: number | null = null;
  for (const r of rows) if (r.asOfMs <= atMs && (best === null || r.asOfMs > best)) best = r.asOfMs;
  return best;
}

function emptyExclusions(): Exclusions {
  const z = () => ({ t24: 0, t1: 0 });
  return { ties: 0, noSnapshot: z(), staleSnapshot: z(), noUsableBook: z(), badBookQuotes: z() };
}

/** Score every game at both times under every method, counting each exclusion. */
export function scoreGames(games: readonly StudyGame[]): {
  scored: ScoredGame[];
  exclusions: Exclusions;
  /** Largest |shin − additive| consensus gap seen (pre-registered check). */
  maxShinAdditiveGap: number;
} {
  const exclusions = emptyExclusions();
  const scored: ScoredGame[] = [];
  let maxShinAdditiveGap = 0;
  for (const g of games) {
    if (g.homeScore === g.awayScore) {
      exclusions.ties += 1;
      continue;
    }
    const y: 0 | 1 = g.homeScore > g.awayScore ? 1 : 0;
    for (const time of Object.keys(FORECAST_TIMES) as ForecastTime[]) {
      const at = g.kickoffMs - FORECAST_TIMES[time];
      const snap = latestAtOrBefore(g.rows, at);
      if (snap === null) {
        exclusions.noSnapshot[time] += 1;
        continue;
      }
      if (at - snap > MAX_SNAPSHOT_AGE_MS) {
        exclusions.staleSnapshot[time] += 1;
        continue;
      }
      const perBook: ScoredGame["perBook"] = [];
      for (const r of g.rows) {
        if (r.asOfMs !== snap) continue;
        const h = americanToImplied(r.homePrice);
        const a = americanToImplied(r.awayPrice);
        if (h === null || a === null || h + a <= 1) {
          exclusions.badBookQuotes[time] += 1;
          continue;
        }
        const p = {} as Record<ResearchDeVigMethod, number>;
        let ok = true;
        for (const o of deVigEvery([h, a])) {
          if (o.sides === null) ok = false;
          else p[o.method] = o.sides[0];
        }
        if (!ok) {
          exclusions.badBookQuotes[time] += 1;
          continue;
        }
        perBook.push({ book: r.book, p });
      }
      if (perBook.length === 0) {
        exclusions.noUsableBook[time] += 1;
        continue;
      }
      const p = {} as Record<ResearchDeVigMethod, number>;
      for (const m of RESEARCH_DE_VIG_METHODS) {
        const c = aggregateConsensus(
          perBook.map((b) => ({ book: b.book, homeProb: b.p[m] })),
          "median",
        );
        // perBook is non-empty and every probability valid, so c is never null
        p[m] = c ? c.homeProb : Number.NaN;
      }
      maxShinAdditiveGap = Math.max(maxShinAdditiveGap, Math.abs(p.shin - p.additive));
      scored.push({ gameId: g.gameId, week: g.week, time, y, books: perBook.length, p, perBook });
    }
  }
  return { scored, exclusions, maxShinAdditiveGap };
}

/** Indexes of each cluster, in first-seen order. */
function groups(keys: readonly string[]): number[][] {
  const m = new Map<string, number[]>();
  keys.forEach((k, i) => {
    const g = m.get(k);
    if (g) g.push(i);
    else m.set(k, [i]);
  });
  return [...m.values()];
}

export interface ClusteredMean {
  n: number;
  clusters: number;
  mean: number;
  lo: number;
  hi: number;
  /** Two-sided bootstrap p, +1 corrected, capped at 1. */
  p: number;
  /** Standard deviation of the resampled means (clustered standard error). */
  se: number;
}

/** Mean with a cluster-resampled 95% interval and two-sided p for mean = 0. */
export function clusteredMean(
  xs: readonly number[],
  clusterOf: readonly string[],
  resamples = STUDY_RESAMPLES,
  seed = STUDY_SEED,
): ClusteredMean | null {
  if (xs.length === 0 || xs.length !== clusterOf.length) return null;
  const gs = groups(clusterOf);
  const c = gs.length;
  const rnd = seededRandom(seed);
  const means: number[] = [];
  for (let r = 0; r < resamples; r += 1) {
    let s = 0;
    let n = 0;
    for (let k = 0; k < c; k += 1) {
      for (const i of gs[Math.floor(rnd() * c)]) {
        s += xs[i];
        n += 1;
      }
    }
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  const pick = (q: number) =>
    means[Math.min(resamples - 1, Math.max(0, Math.floor(q * resamples)))];
  const ge = means.filter((m) => m >= 0).length;
  const le = means.filter((m) => m <= 0).length;
  const mu = means.reduce((s, m) => s + m, 0) / resamples;
  const se = Math.sqrt(means.reduce((s, m) => s + (m - mu) ** 2, 0) / (resamples - 1));
  return {
    n: xs.length,
    clusters: c,
    mean: xs.reduce((s, x) => s + x, 0) / xs.length,
    lo: pick(0.025),
    hi: pick(0.975),
    p: Math.min(1, (2 * (Math.min(ge, le) + 1)) / (resamples + 1)),
    se,
  };
}

export interface HypothesisResult {
  id: string;
  method: ResearchDeVigMethod;
  time: ForecastTime;
  diff: ClusteredMean | null;
  pHolm: number | null;
  /** "better" / "worse" than proportional after Holm, else "inconclusive". */
  verdict: "better" | "worse" | "inconclusive";
  /** Smallest |mean difference| detectable at α = 0.05 two-sided, 80% power. */
  mde: number | null;
}

/** The confirmatory family: per-game log-loss difference vs proportional. */
export function testFamily(scored: readonly ScoredGame[]): HypothesisResult[] {
  const raw = HYPOTHESES.map((h) => {
    const at = scored.filter((s) => s.time === h.time);
    const d = at.map((s) => logLoss(s.p[h.method], s.y) - logLoss(s.p.proportional, s.y));
    return {
      ...h,
      diff: clusteredMean(
        d,
        at.map((s) => s.week),
      ),
    };
  });
  const ps = raw.map((r) => r.diff?.p ?? 1);
  const adj = holm(ps);
  return raw.map((r, i) => {
    const mean = r.diff?.mean ?? 0;
    const sig = r.diff !== null && adj[i] < 0.05;
    return {
      ...r,
      pHolm: r.diff ? adj[i] : null,
      verdict: !sig ? "inconclusive" : mean < 0 ? "better" : "worse",
      mde: r.diff ? (1.96 + 0.8416) * r.diff.se : null,
    };
  });
}

export interface MethodSummary {
  method: ResearchDeVigMethod;
  time: ForecastTime;
  n: number;
  logLoss: number;
  brier: number;
  /** Logistic recalibration y ~ a + b·logit(p); null if it does not converge. */
  intercept: number | null;
  slope: number | null;
  /** Mean (y − p) by band of p. */
  bands: { band: string; n: number; meanResidual: number | null }[];
}

const logit = (p: number) => {
  const q = Math.min(1 - CLIP, Math.max(CLIP, p));
  return Math.log(q / (1 - q));
};

/** Newton–Raphson logistic fit of y on x; null when it does not converge. */
export function logisticFit(
  xs: readonly number[],
  ys: readonly (0 | 1)[],
): { intercept: number; slope: number } | null {
  let a = 0;
  let b = 1;
  for (let it = 0; it < 50; it += 1) {
    let g0 = 0;
    let g1 = 0;
    let h00 = 0;
    let h01 = 0;
    let h11 = 0;
    for (let i = 0; i < xs.length; i += 1) {
      const p = 1 / (1 + Math.exp(-(a + b * xs[i])));
      const w = p * (1 - p);
      g0 += ys[i] - p;
      g1 += (ys[i] - p) * xs[i];
      h00 += w;
      h01 += w * xs[i];
      h11 += w * xs[i] * xs[i];
    }
    const det = h00 * h11 - h01 * h01;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    a += da;
    b += db;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (Math.abs(da) < 1e-10 && Math.abs(db) < 1e-10) return { intercept: a, slope: b };
  }
  return null;
}

const BANDS = [
  { band: "p < 0.3", lo: 0, hi: 0.3 },
  { band: "0.3 ≤ p ≤ 0.7", lo: 0.3, hi: 0.7000001 },
  { band: "p > 0.7", lo: 0.7000001, hi: 1.1 },
];

/** Descriptive scores per method and time (not tested). */
export function summarize(scored: readonly ScoredGame[]): MethodSummary[] {
  const out: MethodSummary[] = [];
  for (const time of Object.keys(FORECAST_TIMES) as ForecastTime[]) {
    const at = scored.filter((s) => s.time === time);
    for (const method of RESEARCH_DE_VIG_METHODS) {
      const ps = at.map((s) => s.p[method]);
      const ys = at.map((s) => s.y);
      const n = at.length;
      const fit = n > 0 ? logisticFit(ps.map(logit), ys) : null;
      out.push({
        method,
        time,
        n,
        logLoss: n ? ps.reduce((s, p, i) => s + logLoss(p, ys[i]), 0) / n : NaN,
        brier: n ? ps.reduce((s, p, i) => s + brier(p, ys[i]), 0) / n : NaN,
        intercept: fit?.intercept ?? null,
        slope: fit?.slope ?? null,
        bands: BANDS.map(({ band, lo, hi }) => {
          const idx = ps.map((p, i) => (p >= lo && p < hi ? i : -1)).filter((i) => i >= 0);
          return {
            band,
            n: idx.length,
            meanResidual: idx.length
              ? idx.reduce((s, i) => s + (ys[i] - ps[i]), 0) / idx.length
              : null,
          };
        }),
      });
    }
  }
  return out;
}

/** Book level (descriptive): each book's own de-vigged price, week-clustered. */
export function bookLevel(scored: readonly ScoredGame[]): {
  method: ResearchDeVigMethod;
  time: ForecastTime;
  diff: ClusteredMean | null;
}[] {
  return HYPOTHESES.map((h) => {
    const d: number[] = [];
    const weeks: string[] = [];
    for (const s of scored.filter((x) => x.time === h.time)) {
      for (const b of s.perBook) {
        d.push(logLoss(b.p[h.method], s.y) - logLoss(b.p.proportional, s.y));
        weeks.push(s.week);
      }
    }
    return { method: h.method, time: h.time, diff: clusteredMean(d, weeks) };
  });
}
