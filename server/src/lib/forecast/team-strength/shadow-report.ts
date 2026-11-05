/**
 * Task 087 (D-134) — the shadow report: every shadow model version on the
 * ledger, paired game by game with the legacy model's latest pregame view
 * of the same game (home perspective), scored on settled games, with
 * favourite-band calibration, the disagreement-vs-closing check, and the
 * predeclared promotion criteria's status. Pure.
 *
 * Task 088 — each pair also carries when the two views were formed; the
 * criteria are judged twice, on every pair (best available) and on the
 * pairs formed inside the declared alignment window (equal information).
 */

import { homeViews, type HomeView } from "../home-gap.ts";
import type { ScoredRecord } from "../scoring.ts";
import {
  evaluatePromotion,
  type PromotionEvidence,
  type PromotionStatus,
} from "./promotion-criteria.ts";
import {
  ALIGNMENT_WINDOWS_VERSION,
  alignmentSummary,
  gapHoursBetween,
  isAligned,
  type AlignmentLine,
} from "./shadow-alignment.ts";

export const SHADOW_SOURCES: ReadonlySet<string> = new Set(["shadow_elo"]);
/** Task 103 (D-142) — the legacy estimator's view written at a shadow checkpoint. */
export const CHECKPOINT_SOURCE = "checkpoint" as const;
/**
 * Rows that exist for evaluation only: scored here, never in a legacy
 * section of the calibration report, never in a gate that trading reads.
 */
export const EVALUATION_SOURCES: ReadonlySet<string> = new Set(["shadow_elo", CHECKPOINT_SOURCE]);

export interface PairedGame {
  providerEventId: string;
  eventStartsAt: Date;
  checkpoint: string | null;
  shadowBps: number;
  legacyBps: number;
  bookBps: number | null;
  closingBps: number | null;
  homeWon: 0 | 1;
  shadowCreatedAt: Date;
  legacyCreatedAt: Date;
  /** shadow − legacy, hours; positive = the legacy view is the older one. */
  gapHours: number;
}

export interface ScoreLine {
  n: number;
  brier: number | null;
  logLoss: number | null;
}

interface Subgroup {
  name: string;
  n: number;
  shadowBrier: number | null;
  legacyBrier: number | null;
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
  subgroups: Subgroup[];
  disagreement: {
    band: string;
    n: number;
    shadowSideWon: number;
    shadowBrier: number | null;
    closingBrier: number | null;
  }[];
  /** Criteria on every pair — the legacy view may predate the shadow row by days. */
  promotion: PromotionStatus;
  /** Task 088 — gap distribution per checkpoint and how many pairs sit inside the window. */
  alignmentVersion: string;
  alignment: AlignmentLine[];
  pairedAligned: number;
  /** Criteria on the aligned pairs only — the equal-information comparison. */
  promotionAligned: PromotionStatus;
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

/** Task 103 — the legacy view written at the same (game, checkpoint), when one exists. */
function checkpointViews(records: readonly ScoredRecord[]): Map<string, HomeView> {
  const out = new Map<string, HomeView>();
  for (const cp of ["t24", "t1"]) {
    const rows = records.filter((r) => r.source === CHECKPOINT_SOURCE && r.checkpoint === cp);
    for (const v of homeViews(rows)) out.set(`${v.providerEventId}|${cp}`, v);
  }
  return out;
}

/**
 * Pair settled shadow rows (latest checkpoint per game) with the legacy
 * view: the checkpoint row of the same (game, checkpoint) when one exists
 * (Task 103), else the legacy model's latest pregame home view of any
 * source.
 */
export function pairShadow(records: readonly ScoredRecord[], modelVersion: string): PairedGame[] {
  const legacy = new Map<string, HomeView>(
    homeViews(records.filter((r) => !SHADOW_SOURCES.has(r.source))).map((v) => [
      v.providerEventId,
      v,
    ]),
  );
  const atCheckpoint = checkpointViews(records);
  const best = new Map<string, ScoredRecord>();
  for (const r of records) {
    if (r.source !== "shadow_elo" || r.modelVersion !== modelVersion) continue;
    if (r.outcome === null || r.voided || r.afterKickoff) continue;
    const cur = best.get(r.providerEventId);
    if (!cur || r.createdAt > cur.createdAt) best.set(r.providerEventId, r);
  }
  const out: PairedGame[] = [];
  for (const [id, s] of best) {
    const l = atCheckpoint.get(`${id}|${s.checkpoint ?? ""}`) ?? legacy.get(id);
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
      shadowCreatedAt: s.createdAt,
      legacyCreatedAt: l.createdAt,
      gapHours: gapHoursBetween(s.createdAt, l.createdAt),
    });
  }
  return out.sort((a, b) => a.eventStartsAt.getTime() - b.eventStartsAt.getTime());
}

/** Mean |predicted − observed| across 10-point probability bins, bps. */
function calibrationError(paired: readonly PairedGame[], f: (g: PairedGame) => number) {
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
}

interface PairScores {
  shadow: ScoreLine;
  legacy: ScoreLine;
  book: ScoreLine;
  subgroups: Subgroup[];
  evidence: PromotionEvidence;
}

/** Everything the criteria need, measured on one set of pairs. */
function scorePairs(paired: readonly PairedGame[]): PairScores {
  const S = score(paired.map((g) => ({ p: g.shadowBps / 10_000, y: g.homeWon })));
  const L = score(paired.map((g) => ({ p: g.legacyBps / 10_000, y: g.homeWon })));
  const withBook = paired.filter((g): g is PairedGame & { bookBps: number } => g.bookBps !== null);
  const B = score(withBook.map((g) => ({ p: g.bookBps / 10_000, y: g.homeWon })));
  const diffs = paired.map(
    (g) => (g.shadowBps / 10_000 - g.homeWon) ** 2 - (g.legacyBps / 10_000 - g.homeWon) ** 2,
  );
  const sub = (name: string, xs: PairedGame[]): Subgroup => ({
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
  return {
    shadow: S,
    legacy: L,
    book: B,
    subgroups,
    evidence: {
      paired: paired.length,
      pairedBrierDiff: mean(diffs),
      pairedBrierCi95: bootstrap(diffs),
      shadowLogLoss: S.logLoss,
      legacyLogLoss: L.logLoss,
      subgroups,
      shadowCalibrationError: calibrationError(paired, (g) => g.shadowBps),
      legacyCalibrationError: calibrationError(paired, (g) => g.legacyBps),
    },
  };
}

const FAVOURITE_BANDS: [number, number][] = [
  [0, 3500],
  [3500, 4500],
  [4500, 5500],
  [5500, 6500],
  [6500, 7500],
  [7500, 10_001],
];
const GAP_BANDS: [number, number][] = [
  [0, 500],
  [500, 1000],
  [1000, 2000],
  [2000, 10_001],
];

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
  const all = scorePairs(paired);
  const withBook = paired.filter((g): g is PairedGame & { bookBps: number } => g.bookBps !== null);
  const favouriteBands = FAVOURITE_BANDS.map(([lo, hi]) => {
    const xs = withBook.filter((g) => g.bookBps >= lo && g.bookBps < hi);
    return {
      band: `${String(lo / 100)}–${String(Math.min(100, hi / 100))}%`,
      n: xs.length,
      won: mean(xs.map((g) => g.homeWon)),
      book: mean(xs.map((g) => g.bookBps / 10_000)),
      shadow: mean(xs.map((g) => g.shadowBps / 10_000)),
      legacy: mean(xs.map((g) => g.legacyBps / 10_000)),
    };
  }).filter((b) => b.n > 0);

  const withClose = paired.filter(
    (g): g is PairedGame & { closingBps: number } => g.closingBps !== null,
  );
  const disagreement = GAP_BANDS.map(([lo, hi]) => {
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
  }).filter((b) => b.n > 0);

  const aligned = paired.filter(isAligned);
  return {
    modelVersion,
    rows: rows.length,
    settled: settled.length,
    paired: paired.length,
    byCheckpoint,
    shadow: all.shadow,
    legacy: all.legacy,
    book: all.book,
    pairedBrierDiff: all.evidence.pairedBrierDiff,
    pairedBrierCi95: all.evidence.pairedBrierCi95,
    favouriteBands,
    subgroups: all.subgroups,
    disagreement,
    promotion: evaluatePromotion(all.evidence),
    alignmentVersion: ALIGNMENT_WINDOWS_VERSION,
    alignment: alignmentSummary(paired),
    pairedAligned: aligned.length,
    promotionAligned: evaluatePromotion(scorePairs(aligned).evidence),
  };
}

/** Task 101 — the venue benchmark scores pairs the same way; shared, not copied. */
export { score as scoreLine, bootstrap };

export function shadowReport(records: readonly ScoredRecord[]): ShadowModelReport[] {
  const versions = [
    ...new Set(records.filter((r) => SHADOW_SOURCES.has(r.source)).map((r) => r.modelVersion)),
  ].sort();
  return versions.map((v) => shadowModelReport(records, v));
}
