/**
 * Task 027 — the pre-trade context from stored data at the placement
 * time: the contract spec in force (Task 013), the market status and the
 * book (Task 012), the fee rules (Task 016), the account, and for a buy
 * Task 026's `risk_status` and Task 024's `check_exposure` for the
 * paper accounts of the mode. A risk read that fails gives null, which
 * the checks treat as a rejection. Read-only.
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
import { micro, num, type Micro } from "../pnl/dec.ts";
import { accountState } from "./account-read.ts";
import { previewCheck } from "./preview-check.ts";
import { bestAsk, walk } from "./book.ts";
import type { PreTradeContext } from "./checks.ts";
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
 */
export async function preTradeContext(
  db: DB,
  venue: string,
  o: OrderRequest,
  t: number,
  mode: Mode,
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
    account: await accountState(db, mode, o.accountId, o.contractId, t),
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
    risk: buy ? await riskOf(db, t) : [],
    exposure: buy
      ? await exposureOf(db, venue, o, t, book ? priceOf(o, book) : null)
      : { ok: true, reasons: [] },
    preview: await previewCheck(db, o, t, mode),
  };
}

async function riskOf(db: DB, t: number): Promise<PreTradeContext["risk"]> {
  try {
    const s = await riskStatusAt(db, "paper", t, t);
    return s.responses.map((r) => ({ response: r.response, because: r.because }));
  } catch {
    return null;
  }
}

const priceOf = (o: OrderRequest, book: NonNullable<PreTradeContext["book"]>): number | null => {
  if (o.limitPrice !== null) return num(o.limitPrice);
  const ts = walk(book, "buy", o.quantity, null, emptyImpact(0), o.contractId, 0);
  const worst = ts.at(-1)?.price ?? bestAsk(book);
  return worst === null ? null : num(worst);
};

async function exposureOf(
  db: DB,
  venue: string,
  o: OrderRequest,
  t: number,
  price: number | null,
): Promise<PreTradeContext["exposure"]> {
  try {
    const info = (await contractInfo(db, [o.contractId])).get(o.contractId);
    if (!info || info.gameId === "unmapped")
      return { ok: false, reasons: ["the contract is not mapped to a game"] };
    if (price === null) return { ok: false, reasons: ["no price to value the position"] };
    const tools = await exposureToolsAt(db, [info.gameId], t);
    const pf = await portfolioStateAt(db, "paper", t);
    if (!tools || !pf.ok) return null;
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
    return { ok: check.ok, reasons: check.reasons };
  } catch {
    return null;
  }
}
