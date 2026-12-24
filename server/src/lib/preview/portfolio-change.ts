/**
 * Plan B2 — the "portfolio change" part of a trade preview: what the
 * previewed purchase would do to the paper portfolio, beside the portfolio
 * as it is and beside no action (`portfolio-intel/change-report.ts`), and
 * the optimizer's one-line answer.
 *
 * It is NOT part of the recorded preview. It is read when the preview is
 * sent, carries its own time, and is added to the response only: the
 * stored preview, its sources, sections, expiry and confirmation are what
 * they were, and a preview recorded before this existed reads the same
 * way. It blocks nothing and confirms nothing.
 *
 * From the preview it takes the contract, the side, the size and the
 * account's id, and nothing else. A preview that was decided or has
 * expired has no change to show: once ordered, the trade may already be in
 * the holdings and would be counted twice.
 *
 * It never throws and never holds a response back longer than its limit:
 * whatever goes wrong is "unavailable" with the reason. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { accountsOf } from "../ledger/store.ts";
import {
  paperChangeReport,
  unavailable,
  type ChangeReport,
} from "../portfolio-intel/change-report.ts";
import { optimizeAllocation, type AllocationAdvice } from "../portfolio-intel/optimizer.ts";
import type { Preview } from "./types.ts";

export type PortfolioChange = ChangeReport & {
  /** The optimizer's answer in one line, for where the size is shown; null when it was not asked. */
  optimizer: string | null;
};
/** A preview as the API sends it. */
export type SentPreview = Preview & { portfolioChange?: PortfolioChange };

/** The longest the analysis may hold a response: a preview is valid for a minute. */
export const TIME_LIMIT_MS = 15_000;

/** The optimizer's answer as one line. It never names a size: under D-163 there is none to name. */
export function optimizerLine(a: Pick<AllocationAdvice, "status" | "reasons">): string {
  const why = a.reasons.join("; ");
  if (a.status === "no_action") return `Portfolio optimizer: no action. Reason: ${why}`;
  if (a.status === "refused") return `Portfolio optimizer: not available. Reason: ${why}`;
  return "Portfolio optimizer: it has a result, which this screen does not show.";
}

async function read(db: DB, p: Preview): Promise<PortfolioChange> {
  const { contractId, side, size, accountId } = p.input;
  if (!(await accountsOf(db, "paper")).some((a) => a.id === accountId))
    return {
      ...unavailable(Date.now(), `${accountId} is not a paper account`),
      optimizer: null,
    };
  const [report, advice] = await Promise.all([
    paperChangeReport(db, { add: [{ contractId, side, contracts: size }], reduce: [] }),
    optimizeAllocation(db, { accountType: "paper", candidates: [{ contractId, side }] }),
  ]);
  return { ...report, optimizer: optimizerLine(advice) };
}

/**
 * @param db the Drizzle client
 * @param p the recorded preview
 * @param decided whether a decision on it is recorded
 * @param limitMs the longest to wait
 */
export async function portfolioChangeOf(
  db: DB,
  p: Preview,
  decided: boolean,
  limitMs: number = TIME_LIMIT_MS,
): Promise<PortfolioChange> {
  const no = (reason: string): PortfolioChange => ({
    ...unavailable(Date.now(), reason),
    optimizer: null,
  });
  if (decided) return no("this preview was already decided");
  if (Date.now() > p.expiresAt) return no("this preview has expired: refresh it");
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<PortfolioChange>((resolve) => {
    timer = setTimeout(() => {
      resolve(no("the analysis took too long"));
    }, limitMs);
  });
  try {
    return await Promise.race([
      read(db, p).catch(() => no("the stored data could not be read")),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
