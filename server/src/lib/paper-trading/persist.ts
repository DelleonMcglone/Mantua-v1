/**
 * Task 027 — saving one engine run: state changes, rests and fills to the
 * paper order log; each fill and its simulated fee, and each settlement
 * of a held paper position, to the Task 022 ledger. Each fill is compared
 * with the costs Task 016 predicted at placement (`compareFill`), which
 * is what feeds Task 016's real-fill comparison as "paper".
 */

import type { DB } from "../../db/client.ts";
import { compareFill } from "../costs/fills.ts";
import type { CostResult } from "../costs/types.ts";
import { appendEvents, eventsOf } from "../ledger/store.ts";
import type { NewEvent } from "../ledger/types.ts";
import type { Vault } from "../ledger/vault.ts";
import { micro, num, share, ZERO } from "../pnl/dec.ts";
import type { PaperAccount } from "./accounts.ts";
import { fillEvents, settlementEvent } from "./ledger-events.ts";
import { settlementsAt } from "./market-read.ts";
import { fillCounts, type ordersOf } from "./orders-read.ts";
import type { EngineState } from "./state.ts";
import { appendTransitions, insertFills, insertRests, type FillRow } from "./store.ts";
import type { Mode } from "./types.ts";

type Rows = Awaited<ReturnType<typeof ordersOf>>;

/** @returns how many fills and ledger events were written */
export async function persistRun(
  db: DB,
  vault: Vault,
  mode: Mode,
  s: EngineState,
  orders: Rows,
  accounts: PaperAccount[],
) {
  await appendTransitions(db, s.transitions);
  await insertRests(db, s.rests);
  const seqs = await fillCounts(
    db,
    orders.map((x) => x.order.id),
  );
  const rows: FillRow[] = [];
  const events: NewEvent[] = [];
  for (const f of s.fills) {
    const o = orders.find((x) => x.order.id === f.orderId);
    const a = accounts.find((x) => x.account.id === f.accountId);
    if (!o || !a) throw new Error(`fill for unknown order ${f.orderId} or account ${f.accountId}`);
    const seq = (seqs.get(f.orderId) ?? 0) + 1;
    seqs.set(f.orderId, seq);
    const predicted = o.row.predictedCosts as CostResult | null;
    const mid = o.row.decisionMid;
    const costCheck =
      predicted?.available && mid !== null
        ? compareFill(predicted, {
            contracts: num(f.quantity),
            averagePrice: num(f.price),
            feesUsd: num(f.fee),
            otherUsd: 0,
            decisionMid: Number(mid),
          })
        : null;
    rows.push({
      fill: f,
      seq,
      mode,
      settingsVersion: o.order.settingsVersion,
      took: f.took,
      costCheck: costCheck ? { source: "paper", ...costCheck } : null,
    });
    events.push(...fillEvents(a.account, o.order, f, seq));
  }
  await insertFills(db, rows);
  const written = await appendEvents(db, vault, events);
  return { fills: rows.length, ledgerEvents: written.appended.length };
}

/**
 * Settle the held paper positions whose contract has an observed settlement by `to`: the same payout a real position gets.
 * @returns how many settlement events were written (repeats are skipped by record id)
 */
export async function settleHeld(db: DB, vault: Vault, accounts: PaperAccount[], to: number) {
  const events: NewEvent[] = [];
  for (const a of accounts) {
    const es = await eventsOf(db, a.account.id);
    const ids = [
      ...new Set(es.flatMap((e) => (e.type === "fill" && e.contractId ? [e.contractId] : []))),
    ];
    const settled = await settlementsAt(db, ids, to);
    for (const [contractId, out] of settled) {
      const mine = es.filter(
        (e) => e.contractId === contractId && e.type === "fill" && e.venueTime <= out.at,
      );
      const bought = mine
        .filter((e) => e.side === "buy")
        .reduce((x, e) => x + micro(e.quantity ?? 0), ZERO);
      const sold = mine
        .filter((e) => e.side === "sell")
        .reduce((x, e) => x + micro(e.quantity ?? 0), ZERO);
      const cost = mine.filter((e) => e.side === "buy").reduce((x, e) => x - micro(e.amount), ZERO);
      const held = bought - sold;
      const fillCost = bought > ZERO ? share(cost, held, bought) : ZERO;
      const e = settlementEvent(
        a.account,
        contractId,
        held,
        fillCost,
        { kind: "paid", payout: micro(out.payout) },
        out.at,
      );
      if (e) events.push(e);
    }
  }
  return (await appendEvents(db, vault, events)).appended.length;
}
