/**
 * Task 027 — the pre-trade context from stored data at the placement
 * time: the contract spec in force (Task 013), the market status and the
 * book (Task 012), the fee rules (Task 016), the account, and for a buy
 * Task 026's `risk_status` and Task 024's `check_exposure` for the
 * paper accounts of the mode, with their outstanding buys counted. A risk
 * read that fails gives null, which the checks treat as a rejection. Each
 * runs in its own (nested) transaction, so a failed read does not end the
 * placement's. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { completeness } from "../contract-spec/completeness.ts";
import { getSpec } from "../contract-spec/store.ts";
import type { Field } from "../contract-spec/model.ts";
import { versionsOf } from "../costs/store.ts";
import { exposureToolsAt } from "../exposure/fit-read.ts";
import { contractInfo } from "../ledger/read.ts";
import { portfolioStateAt } from "../ledger/state-read.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import type { Opportunity, Quote } from "../sizing/types.ts";
import { latestBook, latestStatuses } from "../venue-data/read-rows.ts";
import type { ContractStatus } from "../venue-data/model.ts";
import { micro, num, ZERO, type Micro } from "../pnl/dec.ts";
import { accountState } from "./account-read.ts";
import { previewCheck } from "./preview-check.ts";
import { bestAsk, walk } from "./book.ts";
import { buyReserve, type PreTradeContext } from "./checks.ts";
import { feeRulesAt } from "./fees.ts";
import { emptyImpact } from "./impact.ts";
import { storedBook } from "./market-read.ts";
import type { Mode, OrderRequest } from "./types.ts";

const known = (f: Field<number> | undefined): Micro | null =>
  f?.status === "known" ? micro(f.value) : null;

/**
 * @param db the Drizzle client
 * @param venue the contract's venue
 * @param o the order
 * @param t the placement time
 * @param mode live paper or replay
 * @param asOf when to read the accounts and orders at: `t`, or later when newer ones are recorded
 * @param riskRead the risk status at `t` when the caller has just read it (null: that read failed); an
 *   order being placed never passes it, so placement always reads its own
 */
export async function preTradeContext(
  db: DB,
  venue: string,
  o: OrderRequest,
  t: number,
  mode: Mode,
  asOf: number = t,
  riskRead?: RiskRead | null,
): Promise<PreTradeContext> {
  const spec = await getSpec(db, o.contractId, t);
  const status = (await latestStatuses(db, [o.contractId], new Date(t))).at(0)?.status ?? null;
  const row = await latestBook(db, o.contractId, new Date(t));
  const book = row ? storedBook(row).book : null;
  const tr = spec?.spec.trading;
  const fee = tr?.feeScheduleRef;
  const fees = feeRulesAt(
    await versionsOf(db, venue),
    fee?.status === "known" ? fee.value : null,
    t,
  );
  const c = spec ? completeness(spec.spec) : null;
  const buy = o.side === "buy";
  return {
    t,
    mode,
    account: await accountState(db, mode, o.accountId, o.contractId, asOf),
    spec:
      spec && c && tr
        ? {
            complete: c.complete,
            missing: [...c.missing, ...c.unrecognized.map((u) => `unread rule: ${u}`)],
            tickSize: known(tr.tickSize),
            minOrder: known(tr.minOrderSize),
            maxOrder: known(tr.maxOrderSize),
            positionLimit: known(tr.positionLimit),
          }
        : null,
    status: status as ContractStatus | null,
    book,
    fees,
    risk: buy ? (riskRead === undefined ? await riskOf(db, t) : responsesOf(riskRead)) : [],
    exposure: buy
      ? await exposureOf(db, venue, o, t, asOf, book ? priceOf(o, book, fees, t) : null)
      : { ok: true, reasons: [] },
    preview: await previewCheck(db, o, t, mode),
  };
}

type RiskRead = Pick<Awaited<ReturnType<typeof riskStatusAt>>, "responses">;
/** No status read is null, which the checks treat as a rejection. */
const responsesOf = (s: RiskRead | null): PreTradeContext["risk"] =>
  s?.responses.map((r) => ({ response: r.response, because: r.because })) ?? null;

async function riskOf(db: DB, t: number): Promise<PreTradeContext["risk"]> {
  try {
    return responsesOf(
      await db.transaction((tx) => riskStatusAt(tx as unknown as DB, "paper", t, t)),
    );
  } catch {
    return null;
  }
}

/** The most one contract of the order can cost, fees included: what its reserve holds, or the worst price now. */
const priceOf = (
  o: OrderRequest,
  book: NonNullable<PreTradeContext["book"]>,
  fees: PreTradeContext["fees"],
  t: number,
): number | null => {
  const worst =
    o.limitPrice ??
    walk(book, "buy", o.quantity, null, emptyImpact(0), o.contractId, 0).at(-1)?.price ??
    bestAsk(book);
  if (worst === null) return null;
  if (o.quantity <= ZERO) return num(worst);
  return Math.max(num(worst), num(buyReserve(o, { fees, book, t })) / num(o.quantity));
};

/**
 * Task 024's check for a buy, on the paper portfolio with its outstanding orders.
 * @param o the contract and quantity
 * @param t when the limits, odds and rules are read
 * @param asOf when the portfolio is read
 * @param price the most one contract can cost, fees included
 * @param before count only orders recorded before this order id (the historical audit)
 * @returns null when a read failed
 */
export async function exposureOf(
  db: DB,
  venue: string,
  o: Pick<OrderRequest, "contractId" | "quantity">,
  t: number,
  asOf: number,
  price: number | null,
  before: number | null = null,
): Promise<PreTradeContext["exposure"]> {
  try {
    return await db.transaction(
      async (nested) => {
        const tx = nested as unknown as DB;
        const info = (await contractInfo(tx, [o.contractId])).get(o.contractId);
        if (!info || info.gameId === "unmapped")
          return { ok: false, reasons: ["the contract is not mapped to a game"] };
        if (info.teamKey === "unknown")
          return { ok: false, reasons: ["the contract is not mapped to a team"] };
        if (price === null) return { ok: false, reasons: ["no price to value the position"] };
        const pf = await portfolioStateAt(tx, "paper", asOf, before);
        if (!pf.ok) return { ok: false, reasons: [pf.reason] };
        const held = pf.state.positions().map((p) => p.gameId);
        const tools = await exposureToolsAt(tx, [info.gameId, ...held], t);
        if (!tools) return null;
        const q = num(o.quantity);
        const opportunity = {
          contractId: o.contractId,
          side: "yes",
          venue,
          gameId: info.gameId,
          teamKey: info.teamKey,
          asOf: t,
          minOrder: 0,
          maxOrder: null,
          positionLimit: null,
          liquidityLabel: "adequate",
          conservativeCapacity: q,
          at: () => ({ price }) as Quote,
          sources: {},
        } satisfies Opportunity;
        const check = tools.checkAt(opportunity, pf.state, q);
        return { ok: check.ok, reasons: check.reasons, outstandingUsd: pf.outstandingUsd };
        // one snapshot for the ledger and the orders; placing an order holds the turn instead
      },
      { isolationLevel: "repeatable read" },
    );
  } catch {
    return null;
  }
}
