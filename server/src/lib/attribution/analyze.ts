/**
 * Task 025 — the whole analysis of a set of trades: each trade's report
 * card, the period's attribution (which sums to realized P&L), the
 * decision-level comparisons, the benchmarks, skill against luck and the
 * findings. It runs only when Task 023's tie-out holds for every account
 * in the period: P&L that does not tie to the balances is not explained.
 * Pure.
 */

import { num } from "../pnl/dec.ts";
import type { ScoredCall } from "../trade-quality/track.ts";
import { aggregate, GROUPINGS, type Grouping } from "./aggregate.ts";
import { benchmarks } from "./benchmarks.ts";
import { reportCard } from "./card.ts";
import { byCallType, selection, sizing } from "./decisions.ts";
import { findings } from "./findings.ts";
import { attribute, PART_NAMES, sums, total } from "./identity.ts";
import type { AttributionSettings } from "./settings.ts";
import { clvSignificance, evCalibration, realizedVsExpected, sampleSizeNeeded } from "./skill.ts";
import type { Trade } from "./types.ts";

export interface AnalyzeInput {
  accountType: "paper" | "live";
  trades: readonly Trade[];
  /** Task 020's scored calls of the period. */
  calls: readonly ScoredCall[];
  capitalUsd: number;
  /** Task 023's tie-out of each account for the period. */
  tieOut: { accountId: string; ok: boolean; difference: number }[];
  settings: AttributionSettings;
  /** Positions still open at the period's end: labeled unrealized, not attributed. */
  open: { contractId: string; unrealized: number | null; stale: boolean }[];
  groupBy: Grouping | null;
}

/** @param i the trades and what they are compared with */
export function analyze(i: AnalyzeInput) {
  const failing = i.tieOut.filter((x) => !x.ok);
  if (failing.length > 0)
    return {
      produced: false as const,
      accountType: i.accountType,
      reason: `Task 023's tie-out fails for ${failing.map((x) => `${x.accountId} (difference ${String(x.difference)})`).join(", ")}: attribution is not produced`,
    };
  const rows = i.trades.map((t) => ({
    t,
    c: reportCard(t, i.settings.executionTolerance),
    a: attribute(t),
  }));
  const all = total(rows.map((r) => r.a));
  const groups = new Map(
    (i.groupBy ? [i.groupBy] : GROUPINGS).map((g) => [g, aggregate(rows, g)] as const),
  );
  const clv = rows.flatMap((r) => (r.c.clv.venue === null ? [] : [r.c.clv.venue]));
  const size = sampleSizeNeeded(clv, i.settings);
  return {
    produced: true as const,
    accountType: i.accountType,
    trades: rows.length,
    /** Every trade's parts sum to its realized P&L, and so do the totals. */
    exact: rows.every((r) => sums(r.a)) && sums(all),
    attribution: Object.fromEntries(
      [...PART_NAMES, "realized"].map((k) => [k, num(all[k as keyof typeof all] as bigint)]),
    ),
    cards: rows.map((r) => r.c),
    groups: Object.fromEntries(groups),
    selection: selection(i.trades, i.calls),
    sizing: sizing(i.trades, i.capitalUsd),
    callTypes: byCallType(i.trades, i.calls),
    benchmarks: benchmarks(i.trades, i.calls, i.capitalUsd),
    skill: {
      realizedVsExpected: realizedVsExpected(rows),
      clv: clvSignificance(clv),
      clvUnavailable: rows.length - clv.length,
      calibration: evCalibration(rows),
      sampleSize: size,
      /** Below the trades needed, every conclusion here is interim. */
      interim: size.interim,
    },
    findings: findings(groups, i.settings.minTradesForFinding),
    open: i.open,
    settingsVersion: i.settings.version,
  };
}
export type Analysis = ReturnType<typeof analyze>;
