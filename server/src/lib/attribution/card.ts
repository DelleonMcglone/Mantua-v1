/**
 * Task 025 — one trade's report card. It links what earlier tasks
 * recorded and repeats none of it: the Task 020 call and its prices, the
 * Task 021 thesis and review label, the signal, the EV at entry with its
 * interval, the size and binding limit, the liquidity and robustness
 * labels, the predicted and actual costs, CLV, the outcome, the
 * attribution parts and the process grade, each with its source ids.
 * Pure.
 */

import { num } from "../pnl/dec.ts";
import { shown } from "../pnl/parts.ts";
import { predictedCosts } from "./benchmarks.ts";
import { clvOf } from "./clv.ts";
import { processGrade } from "./grade.ts";
import { attribute, PART_NAMES } from "./identity.ts";
import type { Trade } from "./types.ts";

/** @param t the trade @param tolerance the execution tolerance per contract (versioned setting) */
export function reportCard(t: Trade, tolerance: number) {
  const a = attribute(t);
  const e = t.entry;
  const g = processGrade(t, a, tolerance);
  return {
    id: t.id,
    accountType: t.accountType,
    venue: t.venue,
    contractId: t.contractId,
    gameId: t.gameId,
    team: t.team,
    week: t.week,
    kind: t.kind,
    quantity: num(t.quantity),
    outcome: num(t.parts.total) > 0 ? "won" : num(t.parts.total) < 0 ? "lost" : "even",
    pnl: shown(t.parts),
    attribution: Object.fromEntries(PART_NAMES.map((k) => [k, num(a[k])])),
    call: e
      ? {
          id: e.callId,
          call: e.call,
          followedWait: t.wait ? t.wait.callId : null,
          evAtEntry: e.netEvPerContract,
          evInterval: e.netEvInterval,
          recommendedContracts: e.recommendedContracts,
          bindingLimit: e.bindingLimit,
          liquidity: e.liquidity,
          robustness: e.robustness,
          signal: e.signal,
        }
      : null,
    thesis: t.thesis,
    costs: { predicted: num(predictedCosts(t)), actual: num(t.parts.fees + t.parts.execution) },
    clv: clvOf(t),
    process: g,
    /** Where each number came from. */
    sources: {
      pnl: "Task 023 realized event",
      ledgerEvents: t.eventIds,
      call: e ? `trade_calls ${String(e.callId)}` : null,
      wait: t.wait ? `trade_calls ${String(t.wait.callId)}` : null,
      thesis: t.thesis ? `theses ${String(t.thesis.id)}` : null,
      attributionBasis: a.basis,
    },
  };
}
export type ReportCard = ReturnType<typeof reportCard>;
