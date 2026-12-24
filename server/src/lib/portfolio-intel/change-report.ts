/**
 * PORT-04 — a change to the paper portfolio as an operator reads it: the
 * proposed portfolio, the current one and no action in the same rows, and
 * the ledger's parts the current one is made of. The trade preview and the
 * assistant's portfolio tools both show this and nothing else.
 *
 * Paper only: there is no account type to pass, so real accounts can never
 * be asked for here. The figures are `analyzeChange`'s, read from stored
 * data; nothing is computed in this file.
 *
 * It answers "unavailable" with the reason, and gives no figure, when
 *   - the analysis refuses (an unknown risk state, a contract that cannot
 *     be read or filled, a malformed size);
 *   - the ledger's parts do not sum exactly to its equity, the view does
 *     not reconcile, or a holding has no current mark;
 *   - the ledger's equity or cost is not the one the analysis used.
 * When a game has no usable probabilities, the rows that would need them
 * are null and a note says why: the analysis would carry the game at its
 * largest loss, which is a bound and not a measurement.
 *
 * Read-only and advisory.
 */

import type { DB } from "../../db/client.ts";
import { analyzeChange, type ChangeRequest, type PortfolioAnalysis } from "./change-analysis.ts";
import { readError } from "./context.ts";
import { ADVISORY_NOTE } from "./types.ts";
import { storedViewAt } from "./view-read.ts";

export interface ChangeRow {
  key: string;
  label: string;
  unit: "usd" | "share" | "count";
  /** Null: not available, and a note says why. */
  proposed: number | null;
  current: number | null;
  noAction: number | null;
}

export interface AvailableReport {
  status: "available";
  asOf: number;
  accountType: "paper";
  /** How many paper accounts the figures cover. */
  accounts: number;
  change: { added: number; reduced: number; addedCostUsd: number };
  rows: ChangeRow[];
  /** What the paper portfolio is worth now and the parts that sum to it exactly. */
  ledger: { equityUsd: number; parts: { name: string; usd: number }[] };
  /** Proposed against current, one sentence a topic. */
  tradeoffs: { topic: string; direction: string; text: string }[];
  /** The risk policy's responses in force; empty when the stored state says none is. */
  responses: string[];
  notes: string[];
}
export interface UnavailableReport {
  status: "unavailable";
  asOf: number;
  accountType: "paper";
  reason: string;
}
export type ChangeReport = AvailableReport | UnavailableReport;

export const unavailable = (asOf: number, reason: string): UnavailableReport => ({
  status: "unavailable",
  asOf,
  accountType: "paper",
  reason,
});

/** Sentences that quote a simulated figure: left out when a game cannot be simulated. */
const SIMULATED_TOPICS: readonly string[] = ["tail loss", "drawdown"];
/** The most two dollar figures reached by different routes may differ, for rounding to the cent. */
const CENT = 0.01;

const SCOPE_NOTE =
  "All paper accounts count as one portfolio here, archived and replay accounts included.";
const FILL_NOTE =
  "An addition is priced at the stored order book and assumed to fill in full; a limit price is not used.";
/** True of the stored model, version 1: a test reads the file and fails when it stops being true. */
export const ZERO_CORRELATION_NOTE =
  "The stored NFL correlation estimate is zero, so NFL games are treated as independent: the bad-week figures hold no extra caution for games that go wrong together.";
export const NOT_SIMULATED_NOTE =
  "At least one game has no usable probabilities, so figures that need them are not available.";

type Figure = readonly [
  key: string,
  label: string,
  unit: ChangeRow["unit"],
  /** Whether it needs every game's probabilities. */
  simulated: boolean,
  read: (a: PortfolioAnalysis) => number | null,
];
const FIGURES: readonly Figure[] = [
  ["positions", "Open positions", "count", false, (a) => a.risk.positions],
  ["cost", "Paid for open positions", "usd", false, (a) => a.risk.costUsd],
  ["worst_case", "Loss if every game goes wrong", "usd", false, (a) => a.tail.worstCaseLossUsd],
  [
    "worst_case_share",
    "The same loss, share of capital",
    "share",
    false,
    (a) => a.tail.worstCaseLossPct,
  ],
  ["bad_week", "Bad-week loss", "usd", true, (a) => a.tail.badWeekLossUsd],
  [
    "bad_week_share",
    "Bad-week loss, share of capital",
    "share",
    true,
    (a) => a.tail.badWeekLossPct,
  ],
  ["shortfall", "Average loss in a bad week", "usd", true, (a) => a.tail.expectedShortfallUsd],
  ["loss_chance", "Chance of losing money", "share", true, (a) => a.risk.probabilityOfLoss],
  ["expected", "Expected P&L at market prices", "usd", true, (a) => a.risk.expectedPnlAtMarketUsd],
  [
    "drawdown_bad_week",
    "Below the peak after a bad week",
    "share",
    true,
    (a) => a.drawdown.afterBadWeekPct,
  ],
  [
    "largest_game",
    "Largest game's share of what can be lost",
    "share",
    false,
    (a) => a.concentration.largestShare,
  ],
  [
    "effective_bets",
    "Worth this many equal bets",
    "count",
    false,
    (a) => a.concentration.effectiveBets,
  ],
];

/** Whether every game held has probabilities: the exact expectation is null when one has none. */
const simulated = (a: PortfolioAnalysis): boolean => a.risk.expectedPnlAtMarketUsd !== null;
const near = (a: number, b: number): boolean => Math.abs(a - b) <= CENT;

/**
 * @param db the Drizzle client
 * @param change contracts to add and to take off, and nothing else (`ChangeRequest`)
 */
export async function paperChangeReport(
  db: DB,
  change: ChangeRequest["change"],
): Promise<ChangeReport> {
  const a = await analyzeChange(db, { accountType: "paper", change });
  if (!a.ok) return unavailable(a.asOf, a.reason);
  const no = (reason: string) => unavailable(a.asOf, reason);
  let v: Awaited<ReturnType<typeof storedViewAt>>;
  try {
    v = await storedViewAt(db, "paper", a.asOf);
  } catch (e) {
    return no(`the ledger could not be read: ${readError(e)}`);
  }
  if (!v.ok) return no(v.reason);
  if (!v.partsSumExactly || !v.reconciled)
    return no(`the paper ledger does not reconcile: ${v.warnings.join("; ")}`);
  if (v.staleMarks.length > 0)
    return no(`${String(v.staleMarks.length)} position(s) have no current price`);
  if (
    !near(v.equityUsd, a.capitalUsd) ||
    !near(v.open.costUsd + v.pendingSettlement.costUsd, a.current.risk.costUsd)
  )
    return no("the ledger's figures are not the ones the analysis used");
  const cell = (x: PortfolioAnalysis, f: Figure) => (f[3] && !simulated(x) ? null : f[4](x));
  const all = [a.proposed, a.current, a.noAction].every(simulated);
  return {
    status: "available",
    asOf: a.asOf,
    accountType: "paper",
    accounts: v.accounts.length,
    change: {
      added: a.change.added,
      reduced: a.change.reduced,
      addedCostUsd: a.change.addedCostUsd,
    },
    rows: FIGURES.map((f) => ({
      key: f[0],
      label: f[1],
      unit: f[2],
      proposed: cell(a.proposed, f),
      current: cell(a.current, f),
      noAction: cell(a.noAction, f),
    })),
    ledger: { equityUsd: v.equityUsd, parts: v.parts },
    tradeoffs: a.tradeoffs
      .filter((t) => t.topic !== "uncertainty" && (all || !SIMULATED_TOPICS.includes(t.topic)))
      .map(({ topic, direction, text }) => ({ topic, direction, text })),
    responses: a.riskState.responses.map((r) => `${r.response}: ${r.because}`),
    notes: [
      SCOPE_NOTE,
      ...(a.change.added > 0 ? [FILL_NOTE] : []),
      ...(all ? [] : [NOT_SIMULATED_NOTE]),
      ZERO_CORRELATION_NOTE,
      ...new Set([...a.proposed.flags, ...a.current.flags]),
      ADVISORY_NOTE,
    ],
  };
}
