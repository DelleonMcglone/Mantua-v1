/**
 * Plan B2 — the "portfolio change" part of a trade preview: what the
 * previewed purchase would do to the paper portfolio, beside the portfolio
 * as it is and beside no action (`portfolio-intel/change-report.ts`), and
 * the optimizer's one-line answer.
 *
 * It is NOT part of the recorded preview. A preview is sent at once, with
 * `portfolioChange: { status: "pending" }`, and the screen asks for the
 * change by itself afterwards, so the analysis takes nothing from the
 * minute a preview is valid for. The stored preview, its sources,
 * sections, expiry and confirmation are what they were, and a preview
 * recorded before this existed reads the same way. It blocks nothing and
 * confirms nothing.
 *
 * From the preview it takes the contract, the side, the size and the
 * account's id, and nothing else. A preview that was decided or has
 * expired has no change to show: once ordered, the trade may already be in
 * the holdings and would be counted twice. The decisions and the holdings
 * are read in one snapshot, so an order placed meanwhile is in neither.
 *
 * It never throws and never answers later than its limit: whatever goes
 * wrong is "unavailable" with the reason. Its reads share one connection
 * and stop when it is given up (`one-slot.ts`); the stored preview itself
 * is read there too, so the limit covers every read. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { contractInfo } from "../ledger/read.ts";
import { accountsOf } from "../ledger/store.ts";
import {
  paperChangeReport,
  unavailable,
  type ChangeReport,
} from "../portfolio-intel/change-report.ts";
import { optimizeAllocation, type AllocationAdvice } from "../portfolio-intel/optimizer.ts";
import { inOneSlot } from "./one-slot.ts";
import { decisionsOf } from "./store.ts";
import type { Preview } from "./types.ts";

export type PortfolioChange = ChangeReport & {
  /** The optimizer's answer in one line, for where the size is shown; null when it was not asked. */
  optimizer: string | null;
};
/** A preview as the API sends it: `pending` says that its change can be asked for. */
export type SentPreview = Preview & { portfolioChange?: { status: "pending" } };

/** The longest the analysis may take, waiting for its turn included. */
export const TIME_LIMIT_MS = 5_000;

/** The optimizer's answer as one line. It never names a size: under D-163 there is none to name. */
export function optimizerLine(a: Pick<AllocationAdvice, "status" | "reasons">): string {
  const why = a.reasons.join("; ");
  if (a.status === "no_action") return `Portfolio optimizer: no action. Reason: ${why}`;
  if (a.status === "refused") return `Portfolio optimizer: not available. Reason: ${why}`;
  return "Portfolio optimizer: it has a result, which this screen does not show.";
}

const no = (reason: string): PortfolioChange => ({
  ...unavailable(Date.now(), reason),
  optimizer: null,
});

/** A venue's token id, with the side it is written with: 77 digits that tell a person nothing. */
const TOKEN = /(\d{20,})(?::(yes|no)\b)?/g;

/** The same answer with each token id in its text replaced by the contract's team and game. */
async function named(db: DB, c: PortfolioChange): Promise<PortfolioChange> {
  const text = JSON.stringify(c);
  const ids = [...new Set([...text.matchAll(TOKEN)].map((m) => m[1]))];
  if (ids.length === 0) return c;
  const info = await contractInfo(db, ids).catch(() => new Map<string, never>());
  const name = (_all: string, id: string, side?: string): string => {
    const x = info.get(id);
    const no = side === "no" ? "no side of the " : "";
    return x && x.teamKey !== "unknown"
      ? `the ${no}${x.teamKey.replace(/^.*:/, "")} contract (${x.gameId})`
      : `the ${no}contract ${id.slice(0, 8)}…`;
  };
  return JSON.parse(text, (_key, v: unknown) =>
    typeof v === "string" ? v.replace(TOKEN, name) : v,
  ) as PortfolioChange;
}

async function read(db: DB, p: Preview): Promise<PortfolioChange> {
  const { contractId, side, size, accountId } = p.input;
  if ((await decisionsOf(db, p.id)).length > 0) return no("this preview was already decided");
  if (!(await accountsOf(db, "paper")).some((a) => a.id === accountId))
    return no(`${accountId} is not a paper account`);
  const report = await paperChangeReport(db, {
    add: [{ contractId, side, contracts: size }],
    reduce: [],
  });
  const advice = await optimizeAllocation(db, {
    accountType: "paper",
    candidates: [{ contractId, side }],
  });
  return named(db, { ...report, optimizer: optimizerLine(advice) });
}

/**
 * @param db the Drizzle client
 * @param find reads the recorded preview, on the database it is given
 * @param o the longest to take, and a signal that the caller has gone
 * @returns the change, or null when there is no such preview
 */
export async function portfolioChangeOf(
  db: DB,
  find: (one: DB) => Promise<Preview | null>,
  o: { limitMs?: number; signal?: AbortSignal } = {},
): Promise<PortfolioChange | null> {
  const limitMs = o.limitMs ?? TIME_LIMIT_MS;
  const stop = new AbortController();
  const given = new Promise<PortfolioChange>((resolve) => {
    stop.signal.addEventListener("abort", () => {
      resolve(no("the analysis took too long"));
    });
  });
  const end = () => {
    stop.abort();
  };
  const timer = setTimeout(end, limitMs);
  o.signal?.addEventListener("abort", end);
  if (o.signal?.aborted) end();
  try {
    return await Promise.race([
      inOneSlot(db, stop.signal, limitMs, async (one) => {
        const p = await find(one);
        if (p === null) return null;
        if (Date.now() > p.expiresAt) return no("this preview has expired: refresh it");
        return read(one, p);
      }).catch(() => (stop.signal.aborted ? given : no("the stored data could not be read"))),
      given,
    ]);
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener("abort", end);
  }
}
