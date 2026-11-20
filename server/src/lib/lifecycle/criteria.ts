/**
 * Task 010 — the pre-registered promotion criteria
 * (docs/shadow-promotion-criteria.md), applied to one candidate's evidence
 * at each decision time. Every check must hold at both decision times for
 * a recommendation; before the sample and period are met the result is
 * interim and recommends nothing. A recommendation is never a promotion:
 * `promoted` is always false. Pure.
 */

export const MIN_GAMES = 849;
export const MIN_COVERAGE = 0.99;
export const MAX_FAILURE_RATE = 0.01;
export const NOT_WORSE = 0.002;
export const EQUAL_BAND = 0.005;

export interface MeanCi {
  mean: number;
  lo: number;
  hi: number;
}

export interface DecisionEvidence {
  decision: string;
  /** Scored games in the shadow record under the frozen version. */
  n: number;
  /** A complete season (regular season and playoffs) is in the record. */
  fullSeason: boolean;
  coverage: number;
  failureRate: number;
  openCritical: number;
  slopeCi: [number, number] | null;
  /** Candidate − production log loss, paired. */
  vsProduction: MeanCi | null;
  /** A production favourite-band bias (interval excluding 0) that the candidate fixes, on the same games. */
  biasFixed: boolean;
  /** Candidate − decision-time consensus log loss, paired. */
  vsMarket: MeanCi | null;
  productionVsMarket: MeanCi | null;
  /** Task 007 vault result: model − market log loss and calibration slope interval. */
  vault: { vsMarketMean: number; slopeCi: [number, number] | null } | null;
}

export interface Check {
  decision: string;
  name: string;
  pass: boolean;
}

export interface CriteriaResult {
  interim: boolean;
  recommend: boolean;
  /** Always false: promotion needs the owner's recorded approval. */
  promoted: false;
  checks: Check[];
  notes: string[];
}

const overlap = (a: [number, number], b: [number, number]) => a[0] <= b[1] && b[0] <= a[1];

export function evaluateCriteria(byDecision: readonly DecisionEvidence[]): CriteriaResult {
  const checks: Check[] = [];
  const notes: string[] = [];
  let interim = false;
  for (const e of byDecision) {
    const c = (name: string, pass: boolean) => checks.push({ decision: e.decision, name, pass });
    const enough = e.n >= MIN_GAMES && e.fullSeason;
    if (!enough) interim = true;
    c(`at least ${String(MIN_GAMES)} scored games and a full season`, enough);
    c(`coverage at least ${String(MIN_COVERAGE * 100)}%`, e.coverage >= MIN_COVERAGE);
    c(`run failures at most ${String(MAX_FAILURE_RATE * 100)}%`, e.failureRate <= MAX_FAILURE_RATE);
    c("no unresolved critical failure", e.openCritical === 0);
    c(
      "calibration slope interval includes 1",
      e.slopeCi !== null && e.slopeCi[0] <= 1 && e.slopeCi[1] >= 1,
    );
    const vp = e.vsProduction;
    c(
      `not worse than production (upper bound ≤ +${String(NOT_WORSE)})`,
      vp !== null && vp.hi <= NOT_WORSE,
    );
    const improves = vp !== null && vp.hi < 0;
    const equalAndFixes =
      vp !== null &&
      Math.abs(vp.mean) <= NOT_WORSE &&
      vp.lo >= -EQUAL_BAND &&
      vp.hi <= EQUAL_BAND &&
      e.biasFixed;
    c(
      "significantly better than production, or equal and fixes a known bias",
      improves || equalAndFixes,
    );
    const m = e.vsMarket;
    const contradicts =
      e.vault !== null &&
      m !== null &&
      (e.vault.vsMarketMean - m.mean > m.hi - m.lo ||
        (e.vault.slopeCi !== null && e.slopeCi !== null && !overlap(e.vault.slopeCi, e.slopeCi)));
    if (contradicts)
      notes.push(
        `${e.decision}: the live result contradicts the vault: investigate before any promotion`,
      );
    c("consistent with the Task 007 vault result", !contradicts);
    if (m && m.lo > 0 && e.productionVsMarket && e.productionVsMarket.lo > 0)
      notes.push(
        `${e.decision}: both the candidate and production are significantly worse than the market; market consensus as production is the alternative (owner decision)`,
      );
  }
  const all = checks.every((x) => x.pass);
  return {
    interim,
    recommend: !interim && all && byDecision.length >= 2,
    promoted: false,
    checks,
    notes,
  };
}
