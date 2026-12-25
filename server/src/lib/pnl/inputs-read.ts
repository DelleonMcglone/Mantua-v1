/**
 * Task 023 — what the P&L needs from stored data, for one account type
 * at a time: each account's ledger events (Task 022), the marks of its
 * held positions at as_of, which positions await settlement and what
 * they are expected to pay (the official result under the Task 013
 * spec), and the decision-time mid of each linked Task 020 call.
 * Read-only.
 */

import { and, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import { tradeCalls } from "../../db/schema/trade-calls.ts";
import { predictedPayout } from "../contract-spec/settlement-predict.ts";
import { gameResult } from "../contract-spec/settlement-store.ts";
import { getSpec } from "../contract-spec/store.ts";
import { markKey, type LastExit } from "../ledger/mark.ts";
import { lastExitAt, marksAt } from "../ledger/mark-read.ts";
import { held, positionsAt } from "../ledger/positions.ts";
import { contractInfo, ledgerAt } from "../ledger/read.ts";
import type { AccountType } from "../ledger/types.ts";
import type { Facts } from "../trade-quality/types.ts";
import type { AccountInput } from "./account-pnl.ts";
import type { LotMethod } from "./lots.ts";
import { resultAt } from "./result-read.ts";

/** The lot method in force when P&L is produced: it applies to all history. */
export { lotMethodAt } from "../ledger/settings.ts";

/** The linked Task 020 calls of some events: their call, signal and decision-time mid, by call id. */
export async function callsOf(db: DB, ids: readonly number[]) {
  const out = new Map<number, { call: string; signal: string; mid: number | null; asOf: number }>();
  if (ids.length === 0) return out;
  const rows = await db
    .select()
    .from(tradeCalls)
    .where(inArray(tradeCalls.id, [...ids]));
  for (const r of rows) {
    const f = r.facts as Facts;
    out.set(r.id, {
      call: r.call,
      signal: f.signal.source,
      mid: f.gap.marketMid,
      asOf: r.asOf.getTime(),
    });
  }
  return out;
}

/** What the venue paid per contract, for the payouts stored by as_of. */
async function storedPayoutsAt(db: DB, ids: readonly string[], asOf: number) {
  if (ids.length === 0) return new Map<string, number>();
  const s = contractSettlements;
  const rows = await db
    .select({ id: s.contractId, payout: s.actualPayout })
    .from(s)
    .where(and(inArray(s.contractId, [...ids]), lte(s.observedAt, new Date(asOf))));
  return new Map(rows.map((r) => [r.id, Number(r.payout)]));
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 * @param method the lot method
 * @returns one input per account of that type, with the contract mapping, the linked calls and the accounts archived at as_of
 */
export async function accountInputs(db: DB, type: AccountType, asOf: number, method: LotMethod) {
  const l = await ledgerAt(db, type, asOf);
  const info = await contractInfo(db, l.ids);
  const all = [...l.events.values()].flat();
  const calls = await callsOf(db, [...new Set(all.flatMap((e) => e.links?.callId ?? []))]);
  const decisionMid = new Map(
    [...calls].flatMap(([id, c]) => (c.mid === null ? [] : [[id, c.mid] as [number, number]])),
  );
  const storedPayouts = await storedPayoutsAt(db, l.ids, asOf);
  const inputs: AccountInput[] = [];
  for (const account of l.accounts) {
    const events = l.events.get(account.id) ?? [];
    const open = held(positionsAt(events, asOf, l.closed, method));
    const waiting = open.filter((p) => p.status === "pending settlement");
    const expectedPayout = new Map<string, number>();
    for (const p of waiting) {
      const spec = await getSpec(db, p.contractId, asOf);
      const game = info.get(p.contractId)?.gameId;
      if (!spec || !game || game === "unmapped") continue;
      const paid = predictedPayout(spec.spec, await gameResult(db, game)).payout;
      if (typeof paid === "number") expectedPayout.set(p.contractId, paid);
    }
    // one waiting to be paid is carried at cost: its mark is for the drawdown alone
    const marks = await marksAt(db, open, asOf);
    const knownPayouts = new Map<string, number>();
    const lastExits = new Map<string, LastExit>();
    for (const p of open) {
      const m = marks.get(markKey(p.accountId, p.contractId));
      const value = (m?.current ?? m?.lastGood)?.exitValue ?? null;
      if (value === null || m?.basis === "settlement payout")
        lastExits.set(
          p.contractId,
          await lastExitAt(
            db,
            p,
            events.filter((e) => e.contractId === p.contractId),
            asOf,
          ),
        );
      if (m?.current?.exitValue == null || p.status === "pending settlement") {
        const spec = await getSpec(db, p.contractId, asOf);
        const game = info.get(p.contractId)?.gameId;
        const result = spec && game ? await resultAt(db, game, asOf) : null;
        const pays = spec && result ? predictedPayout(spec.spec, result).payout : null;
        if (typeof pays === "number") knownPayouts.set(p.contractId, pays);
      }
    }
    inputs.push({
      account,
      events,
      asOf,
      method,
      marks,
      lastExits,
      storedPayouts,
      knownPayouts,
      pending: new Set(waiting.map((p) => p.contractId)),
      expectedPayout,
      decisionMid,
    });
  }
  return { inputs, info, calls, archived: l.archived };
}
