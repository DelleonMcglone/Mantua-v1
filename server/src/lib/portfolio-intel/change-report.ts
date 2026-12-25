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
 *   - a contract is closed or settled and the ledger has not been paid;
 *   - what a paper buy can still cost cannot be determined;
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
import type { ViewResult } from "./portfolio-view.ts";
import { storedPaperViewAt, type PaperView } from "./view-read.ts";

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
  "All paper accounts count as one portfolio here, replay accounts included. An account archived by a reset adds no capital, but what it still holds counts as risk.";
const BASIS_NOTE =
  "Losses and gains are measured from what was paid, to the end of the games, and shares of capital are of cash plus what was paid. The fall from the peak compares the cash and payouts there would be then with the highest value so far.";
const REDUCTION_NOTE = "What is taken off is counted at its current exit value in those shares.";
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
  ["positions", "Different contracts held", "count", false, (a) => a.contracts],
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
 * Why the ledger's view and the analysis cannot be shown together, or null.
 * @param v the view of the same accounts at the same time
 * @param used the equity and the cost the analysis worked from
 */
export function viewProblem(
  v: Extract<ViewResult, { ok: true }>,
  used: { capitalUsd: number; costUsd: number },
): string | null {
  if (!v.partsSumExactly || !v.reconciled)
    return `the paper ledger does not reconcile: ${v.warnings.join("; ")}`;
  // closed or settled at the venue, and no payment in the ledger yet: carried at cost, which is not a value
  if (v.pendingSettlement.positions > 0)
    return `${String(v.pendingSettlement.positions)} position(s) are on a market that has closed or settled and have not been paid into the paper ledger yet`;
  if (v.staleMarks.length > 0)
    return `${String(v.staleMarks.length)} position(s) have no current price`;
  if (
    !near(v.equityUsd, used.capitalUsd) ||
    !near(v.open.costUsd + v.pendingSettlement.costUsd, used.costUsd)
  )
    return "the ledger's figures are not the ones the analysis used";
  return null;
}

const dollars = (x: number): string => `$${x.toFixed(2)}`;
/** A most, rounded up to the cent, so it is never below the amount. */
const atMost = (x: number): string => dollars(Math.ceil(x * 100 - 1e-6) / 100);

/** What the figures leave out or lean on in this portfolio, said only when it applies. */
export function paperNotes(
  p: Pick<PaperView, "working" | "missing" | "replay" | "archived"> & {
    view: Extract<ViewResult, { ok: true }>;
  },
): string[] {
  const { view, working, missing, replay, archived } = p;
  const partly = view.positions.filter((x) => x.liquidity === "partly exitable").length;
  const out: string[] = [];
  if (working.buys > 0)
    out.push(
      `${String(working.buys)} paper buy order(s) are still working. The preview's "Portfolio impact" section counts them as if they had filled; the figures here do not. They hold back ${dollars(working.reservedUsd)}${working.archivedUsd > 0 ? ` (${dollars(working.archivedUsd)} of it in accounts a reset archived, whose cash is not counted)` : ""}, and if they fill, up to that much more can be lost.`,
    );
  if (missing.orders > 0) {
    const cash =
      missing.archived === 0
        ? "and cash, available cash and equity still include the money for them."
        : missing.archived === missing.orders
          ? "and neither is the money for them: accounts a reset archived made them, and their cash is not counted."
          : `and cash, available cash and equity still include the money for those of accounts in use. ${String(missing.archived)} of the orders are of accounts a reset archived, whose cash is not counted.`;
    out.push(
      `${String(missing.orders)} ended paper buy order(s) filled more than the ledger holds: contracts ${missing.usd === null ? "whose cost the recorded fills do not show" : `that cost up to ${atMost(missing.usd)}`} are in none of the figures here, ${cash} "Portfolio impact" counts them.`,
    );
  }
  if (working.sells > 0)
    out.push(
      `${String(working.sells)} paper sell order(s) are still working: the contracts they offer are counted as held, and a loss they offset would grow if they fill.`,
    );
  if (partly > 0)
    out.push(
      `${String(partly)} position(s) are only partly exitable now: the part the stored bids would not take counts as zero in what the portfolio is worth.`,
    );
  if (replay.accounts > 0)
    out.push(
      `Capital here includes ${String(replay.accounts)} replay account(s) worth ${dollars(replay.equityUsd)} of the ${dollars(view.equityUsd)}: every share of capital and the fall from the peak look smaller for it.`,
    );
  if (archived.positions > 0)
    out.push(
      `${String(archived.positions)} position(s) worth ${dollars(archived.valueUsd)} now are held by accounts a reset archived. The figures count what they can lose, and capital, with the cash and cost it is made of, leaves them out. The risk policy measures a loss there on that account's own money, so no fall from the peak after a bad week is given while they are held.`,
    );
  return out;
}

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
  let paper: PaperView;
  try {
    paper = await storedPaperViewAt(db, a.asOf);
  } catch (e) {
    return no(`the ledger could not be read: ${readError(e)}`);
  }
  const v = paper.view;
  if (!v.ok) return no(v.reason);
  const problem = viewProblem(v, { capitalUsd: a.capitalUsd, costUsd: a.current.risk.costUsd });
  if (problem !== null) return no(problem);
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
      ...paperNotes({ ...paper, view: v }),
      SCOPE_NOTE,
      BASIS_NOTE,
      ...(a.change.reduced > 0 ? [REDUCTION_NOTE] : []),
      ...(a.change.added > 0 ? [FILL_NOTE] : []),
      ...(all ? [] : [NOT_SIMULATED_NOTE]),
      ZERO_CORRELATION_NOTE,
      ...new Set([...a.proposed.flags, ...a.current.flags]),
      ADVISORY_NOTE,
    ],
  };
}
