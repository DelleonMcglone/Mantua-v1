/**
 * Price-gap test — the report: coverage counts first (what could be
 * evaluated at each decision time and why not), then the measures at each
 * threshold and the plan's one line. Pure. The report holds counts and
 * aggregates only; venue prices stay in the operator's detail file
 * (D-139 condition 2).
 */

import {
  summarize,
  tradesAt,
  verdict,
  type Reading,
  type Summary,
  type Verdict,
} from "./measures.ts";
import {
  DECISIONS,
  FINAL_READING_TRADES,
  FIRST_READING_TRADES,
  MAX_CONSENSUS_AGE_MS,
  PLAN_ID,
  PLAN_PATH,
  PRIMARY_THRESHOLD,
  RESAMPLES,
  SECONDARY_THRESHOLDS,
  SEED,
  SIZE_CONTRACTS,
} from "./plan.ts";
import { consensusFresh, eligibleSides, fills, type GameAtDecision } from "./rule.ts";

export interface Coverage {
  decision: string;
  /** Settled games: at least one winner contract with a recorded settlement. */
  settled: number;
  /** …with any stored book at or before the decision time. */
  storedBook: number;
  /** …with a book that is fresh by Task 012's rule. */
  freshBook: number;
  /** …with a consensus row at the decision time. */
  consensus: number;
  /** …whose consensus is within the age limit. */
  consensusWithinLimit: number;
  /** …with at least one side the rule may consider. */
  eligible: number;
  /** …with at least one such side that passes the fill condition. */
  fillable: number;
  /** Why sides could not be evaluated, by reason, counted per side. */
  notEvaluable: Record<string, number>;
  /** The larger net edge per contract of each eligible game: how far prices were from the threshold. Descriptive. */
  bestNetEdge: { games: number; min: number; median: number; max: number } | null;
}

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/**
 * @param decision the decision time's label
 * @param games every settled game at that decision time
 */
export function coverage(decision: string, games: readonly GameAtDecision[]): Coverage {
  const any = (f: (g: GameAtDecision) => boolean): number => games.filter(f).length;
  const reasons: Record<string, number> = {};
  for (const s of games.flatMap((g) => g.sides))
    if (!s.eval.evaluable) reasons[s.eval.reason] = (reasons[s.eval.reason] ?? 0) + 1;
  const best = games
    .map((g) => eligibleSides(g).map((s) => s.eval.netEdge))
    .filter((xs) => xs.length > 0)
    .map((xs) => Math.max(...xs))
    .sort((a, b) => a - b);
  const mid = best.length >> 1;
  return {
    decision,
    settled: games.length,
    storedBook: any((g) => g.sides.some((s) => s.book !== "none")),
    freshBook: any((g) => g.sides.some((s) => s.book === "fresh")),
    consensus: any((g) => g.consensusAsOf !== null),
    consensusWithinLimit: any(consensusFresh),
    eligible: any((g) => eligibleSides(g).length > 0),
    fillable: any((g) => eligibleSides(g).some((s) => fills(s.eval))),
    notEvaluable: reasons,
    bestNetEdge:
      best.length === 0
        ? null
        : {
            games: best.length,
            min: r4(best[0] ?? 0),
            median: r4(
              best.length % 2 === 1
                ? (best[mid] ?? 0)
                : ((best[mid - 1] ?? 0) + (best[mid] ?? 0)) / 2,
            ),
            max: r4(best.at(-1) ?? 0),
          },
  };
}

export interface PriceGapInput {
  /** Games with a mapped winner contract that have kicked off, settled or not. */
  kickedOff: number;
  /** Settled games at each decision time, in the plan's order. */
  byDecision: readonly (readonly GameAtDecision[])[];
}

export interface PriceGapReport {
  planId: string;
  plan: { path: string; sha256: string };
  generatedAt: string;
  config: {
    decisions: string[];
    sizeContracts: number;
    primaryThreshold: number;
    secondaryThresholds: number[];
    maxConsensusAgeMinutes: number;
    firstReadingTrades: number;
    finalReadingTrades: number;
    seed: number;
    resamples: number;
  };
  kickedOff: number;
  notSettledYet: number;
  coverage: Coverage[];
  /** Games eligible at both decision times. */
  eligibleAtBoth: number;
  results: { decision: string; primary: Summary; secondary: Summary[] }[];
  reading: Reading | null;
  verdict: Verdict;
}

/**
 * @param input the settled games at each decision time
 * @param planSha256 the pre-registration file's SHA-256
 * @param generatedAt ISO time of the run
 * @param reading the reading asked for, or null (interim)
 */
export function priceGapReport(
  input: PriceGapInput,
  planSha256: string,
  generatedAt: string,
  reading: Reading | null,
): PriceGapReport {
  const results = DECISIONS.map((d, k) => {
    const games = input.byDecision[k] ?? [];
    return {
      decision: d.label,
      primary: summarize(tradesAt(games, PRIMARY_THRESHOLD), PRIMARY_THRESHOLD),
      secondary: SECONDARY_THRESHOLDS.map((t) => summarize(tradesAt(games, t), t)),
    };
  });
  const eligibleIds = input.byDecision.map(
    (games) => new Set(games.filter((g) => eligibleSides(g).length > 0).map((g) => g.gameId)),
  );
  const settled = new Set(input.byDecision.flatMap((games) => games.map((g) => g.gameId)));
  return {
    planId: PLAN_ID,
    plan: { path: PLAN_PATH, sha256: planSha256 },
    generatedAt,
    config: {
      decisions: DECISIONS.map((d) => d.label),
      sizeContracts: SIZE_CONTRACTS,
      primaryThreshold: PRIMARY_THRESHOLD,
      secondaryThresholds: [...SECONDARY_THRESHOLDS],
      maxConsensusAgeMinutes: MAX_CONSENSUS_AGE_MS / 60_000,
      firstReadingTrades: FIRST_READING_TRADES,
      finalReadingTrades: FINAL_READING_TRADES,
      seed: SEED,
      resamples: RESAMPLES,
    },
    kickedOff: input.kickedOff,
    notSettledYet: input.kickedOff - settled.size,
    coverage: DECISIONS.map((d, k) => coverage(d.label, input.byDecision[k] ?? [])),
    eligibleAtBoth: [...(eligibleIds[0] ?? [])].filter((id) => eligibleIds[1]?.has(id)).length,
    results,
    reading,
    verdict: verdict(
      results.map((r) => r.primary),
      reading,
    ),
  };
}
