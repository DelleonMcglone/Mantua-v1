/**
 * Task 087 (D-134) — the shadow report: every shadow model version on the
 * ledger, paired game by game with the legacy model's latest pregame view
 * of the same game (home perspective), scored on settled games, with
 * favourite-band calibration, the disagreement-vs-closing check, and the
 * predeclared promotion criteria's status. Pure.
 */

import { homeViews, type HomeView } from "../home-gap.ts";
import type { ScoredRecord } from "../scoring.ts";
import {
  PROMOTION_CRITERIA,
  type CriterionStatus,
  type PromotionStatus,
} from "./promotion-criteria.ts";

export const SHADOW_SOURCES: ReadonlySet<string> = new Set(["shadow_elo"]);

export interface PairedGame {
  providerEventId: string;
  eventStartsAt: Date;
  checkpoint: string | null;
  shadowBps: number;
  legacyBps: number;
  bookBps: number | null;
  closingBps: number | null;
  homeWon: 0 | 1;
}

export interface ScoreLine {
  n: number;
  brier: number | null;
  logLoss: number | null;
}

export interface ShadowModelReport {
  modelVersion: string;
  rows: number;
  settled: number;
  paired: number;
  byCheckpoint: Record<string, number>;
  shadow: ScoreLine;
  legacy: ScoreLine;
  book: ScoreLine;
  pairedBrierDiff: number | null;
  pairedBrierCi95: [number, number] | null;
  favouriteBands: {
    band: string;
    n: number;
    won: number | null;
    book: number | null;
    shadow: number | null;
    legacy: number | null;
  }[];
  subgroups: { name: string; n: number; shadowBrier: number | null; legacyBrier: number | null }[];
  disagreement: {
    band: string;
    n: number;
    shadowSideWon: number;
    shadowBrier: number | null;
    closingBrier: number | null;
  }[];
  promotion: PromotionStatus;
}

const EPS = 1e-6;
const score = (ps: readonly { p: number; y: 0 | 1 }[]): ScoreLine => {
  if (ps.length === 0) return { n: 0, brier: null, logLoss: null };
  let b = 0;
  let ll = 0;
  for (const { p, y } of ps) {
    b += (p - y) ** 2;
    const q = Math.min(1 - EPS, Math.max(EPS, p));
    ll -= y === 1 ? Math.log(q) : Math.log(1 - q);
  }
  return { n: ps.length, brier: b / ps.length, logLoss: ll / ps.length };
};
const mean = (xs: readonly number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

function bootstrap(d: readonly number[], n = 2000): [number, number] | null {
  if (d.length < 2) return null;
  let seed = 20261105;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const means: number[] = [];
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    for (let j = 0; j < d.length; j += 1) s += d[Math.floor(rnd() * d.length)];
    means.push(s / d.length);
  }
  means.sort((a, b) => a - b);
  return [means[Math.floor(0.025 * n)], means[Math.floor(0.975 * n)]];
}

/** Pair settled shadow rows (latest checkpoint per game) with the legacy latest pregame home view. */
export function pairShadow(records: readonly ScoredRecord[], modelVersion: string): PairedGame[] {
  const legacy = new Map<string, HomeView>(
    homeViews(records.filter((r) => !SHADOW_SOURCES.has(r.source))).map((v) => [
      v.providerEventId,
      v,
    ]),
  );
  const best = new Map<string, ScoredRecord>();
  for (const r of records) {
    if (r.source !== "shadow_elo" || r.modelVersion !== modelVersion) continue;
    if (r.outcome === null || r.voided || r.afterKickoff) continue;
    const cur = best.get(r.providerEventId);
    if (!cur || r.createdAt > cur.createdAt) best.set(r.providerEventId, r);
  }
  const out: PairedGame[] = [];
  for (const [id, s] of best) {
    const l = legacy.get(id);
    if (!l || s.outcome === null) continue;
    const flip = s.outcomeIndex !== 0;
    out.push({
      providerEventId: id,
      eventStartsAt: s.eventStartsAt,
      checkpoint: s.checkpoint,
      shadowBps: flip ? 10_000 - s.agentBps : s.agentBps,
      legacyBps: l.agentHomeBps,
      bookBps: flip
        ? s.referenceBookBps === null
          ? null
          : 10_000 - s.referenceBookBps
        : s.referenceBookBps,
      closingBps: s.closingBps === null ? null : flip ? 10_000 - s.closingBps : s.closingBps,
      homeWon: flip ? (s.outcome === 1 ? 0 : 1) : s.outcome,
    });
  }
  return out.sort((a, b) => a.eventStartsAt.getTime() - b.eventStartsAt.getTime());
}

export function shadowModelReport(
  records: readonly ScoredRecord[],
  modelVersion: string,
): ShadowModelReport {
  const rows = records.filter((r) => r.source === "shadow_elo" && r.modelVersion === modelVersion);
  const settled = rows.filter((r) => r.outcome !== null && !r.voided && !r.afterKickoff);
  const paired = pairShadow(records, modelVersion);
  const byCheckpoint: Record<string, number> = {};
  for (const r of rows) {
    const k = r.checkpoint ?? "unknown";
    byCheckpoint[k] = (byCheckpoint[k] ?? 0) + 1;
  }
  const S = score(paired.map((g) => ({ p: g.shadowBps / 10_000, y: g.homeWon })));
  const L = score(paired.map((g) => ({ p: g.legacyBps / 10_000, y: g.homeWon })));
  const withBook = paired.filter((g): g is PairedGame & { bookBps: number } => g.bookBps !== null);
  const B = score(withBook.map((g) => ({ p: g.bookBps / 10_000, y: g.homeWon })));
  const diffs = paired.map(
    (g) => (g.shadowBps / 10_000 - g.homeWon) ** 2 - (g.legacyBps / 10_000 - g.homeWon) ** 2,
  );
  const d = mean(diffs);
  const ci = bootstrap(diffs);

  const bands: [number, number][] = [
    [0, 3500],
    [3500, 4500],
    [4500, 5500],
    [5500, 6500],
    [6500, 7500],
    [7500, 10_001],
  ];
  const favouriteBands = bands
    .map(([lo, hi]) => {
      const xs = withBook.filter((g) => g.bookBps >= lo && g.bookBps < hi);
      return {
        band: `${String(lo / 100)}–${String(Math.min(100, hi / 100))}%`,
        n: xs.length,
        won: mean(xs.map((g) => g.homeWon)),
        book: mean(xs.map((g) => g.bookBps / 10_000)),
        shadow: mean(xs.map((g) => g.shadowBps / 10_000)),
        legacy: mean(xs.map((g) => g.legacyBps / 10_000)),
      };
    })
    .filter((b) => b.n > 0);

  const sub = (name: string, xs: PairedGame[]) => ({
    name,
    n: xs.length,
    shadowBrier: score(xs.map((g) => ({ p: g.shadowBps / 10_000, y: g.homeWon }))).brier,
    legacyBrier: score(xs.map((g) => ({ p: g.legacyBps / 10_000, y: g.homeWon }))).brier,
  });
  const subgroups = [
    sub(
      "home favourite (book > 50%)",
      withBook.filter((g) => g.bookBps > 5000),
    ),
    sub(
      "home underdog (book < 50%)",
      withBook.filter((g) => g.bookBps < 5000),
    ),
  ];

  const withClose = paired.filter(
    (g): g is PairedGame & { closingBps: number } => g.closingBps !== null,
  );
  const gapBands: [number, number][] = [
    [0, 500],
    [500, 1000],
    [1000, 2000],
    [2000, 10_001],
  ];
  const disagreement = gapBands
    .map(([lo, hi]) => {
      const xs = withClose.filter(
        (g) =>
          Math.abs(g.shadowBps - g.closingBps) >= lo && Math.abs(g.shadowBps - g.closingBps) < hi,
      );
      return {
        band: `${String(lo / 100)}–${String(Math.min(100, hi / 100))} pts`,
        n: xs.length,
        shadowSideWon: xs.filter((g) =>
          g.shadowBps > g.closingBps ? g.homeWon === 1 : g.homeWon === 0,
        ).length,
        shadowBrier: score(xs.map((g) => ({ p: g.shadowBps / 10_000, y: g.homeWon }))).brier,
        closingBrier: score(xs.map((g) => ({ p: g.closingBps / 10_000, y: g.homeWon }))).brier,
      };
    })
    .filter((b) => b.n > 0);

  const C = PROMOTION_CRITERIA;
  const calErr = (f: (g: PairedGame) => number) => {
    const bins = new Map<number, { p: number; y: number; n: number }>();
    for (const g of paired) {
      const i = Math.min(9, Math.floor(f(g) / 1000));
      const b = bins.get(i) ?? { p: 0, y: 0, n: 0 };
      b.p += f(g);
      b.y += g.homeWon * 10_000;
      b.n += 1;
      bins.set(i, b);
    }
    let tot = 0;
    let err = 0;
    for (const b of bins.values()) {
      tot += b.n;
      err += b.n * Math.abs(b.p / b.n - b.y / b.n);
    }
    return tot ? err / tot : null;
  };
  const shadowCal = calErr((g) => g.shadowBps);
  const legacyCal = calErr((g) => g.legacyBps);
  const worstSub = subgroups
    .filter((s) => s.n >= C.minSubgroupGames && s.shadowBrier !== null && s.legacyBrier !== null)
    .map((s) => (s.shadowBrier as number) - (s.legacyBrier as number));
  const criteria: CriterionStatus[] = [
    {
      name: "paired settled games",
      required: `≥ ${String(C.minPairedGames)}`,
      observed: String(paired.length),
      met: paired.length >= C.minPairedGames,
    },
    {
      name: "Brier improvement (legacy − shadow)",
      required: `≥ ${String(C.minBrierImprovement)}`,
      observed: d === null ? "—" : (-d).toFixed(4),
      met: d === null ? null : -d >= C.minBrierImprovement,
    },
    {
      name: "95% interval of paired difference excludes zero",
      required: "yes",
      observed: ci ? `[${ci[0].toFixed(4)}, ${ci[1].toFixed(4)}]` : "—",
      met: ci ? ci[1] < 0 : null,
    },
    {
      name: "log loss no worse",
      required: `shadow − legacy ≤ ${String(C.maxLogLossRegression)}`,
      observed: S.logLoss !== null && L.logLoss !== null ? (S.logLoss - L.logLoss).toFixed(4) : "—",
      met:
        S.logLoss !== null && L.logLoss !== null
          ? S.logLoss - L.logLoss <= C.maxLogLossRegression
          : null,
    },
    {
      name: "no subgroup worse than legacy",
      required: `max regression ≤ ${String(C.maxSubgroupRegression)} (n ≥ ${String(C.minSubgroupGames)})`,
      observed: worstSub.length ? Math.max(...worstSub).toFixed(4) : "no subgroup large enough",
      met: worstSub.length ? Math.max(...worstSub) <= C.maxSubgroupRegression : null,
    },
    {
      name: "calibration error no worse",
      required: "shadow ≤ legacy",
      observed:
        shadowCal !== null && legacyCal !== null
          ? `${(shadowCal / 100).toFixed(1)} vs ${(legacyCal / 100).toFixed(1)} pts`
          : "—",
      met: shadowCal !== null && legacyCal !== null ? shadowCal <= legacyCal : null,
    },
  ];
  return {
    modelVersion,
    rows: rows.length,
    settled: settled.length,
    paired: paired.length,
    byCheckpoint,
    shadow: S,
    legacy: L,
    book: B,
    pairedBrierDiff: d,
    pairedBrierCi95: ci,
    favouriteBands,
    subgroups,
    disagreement,
    promotion: { version: C.version, allMet: criteria.every((c) => c.met === true), criteria },
  };
}

export function shadowReport(records: readonly ScoredRecord[]): ShadowModelReport[] {
  const versions = [
    ...new Set(records.filter((r) => SHADOW_SOURCES.has(r.source)).map((r) => r.modelVersion)),
  ].sort();
  return versions.map((v) => shadowModelReport(records, v));
}
