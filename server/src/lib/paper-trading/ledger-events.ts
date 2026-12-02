/**
 * Task 027 — paper events as Task 022 ledger events, so Tasks 023–026
 * read paper accounts exactly as they read any account. Every event has
 * source `paper`, a note saying it is simulated, and links to the paper
 * order, the mode and the simulation settings version. Record ids are
 * derived from the order and fill, so writing a run again adds nothing.
 *
 *   deposit     the starting capital the owner chose
 *   fill        one per fill level: −quantity × price for a buy, + for a sell
 *   fee         the simulated fee of that level (Task 016's schedule), when not zero
 *   settlement  quantity × what the venue paid per contract
 *   refund      a void: the contracts' fill cost, or their value at the mid, per the spec (Task 013)
 *
 * Order state changes (cancellations included) move no cash or position
 * and are kept in the paper order log, not the ledger. Pure.
 */

import type { Account, NewEvent } from "../ledger/types.ts";
import { mul, num, ZERO, type Micro } from "../pnl/dec.ts";
import type { Order, SimFill } from "./types.ts";

const base = (a: Account, venueTime: number, note: string) => ({
  accountId: a.id,
  venue: a.venue,
  currency: a.currency,
  venueTime,
  source: "paper" as const,
  reverses: null,
  estimated: false,
  note,
});

/** The starting capital, as the account's first event. */
export function depositEvent(a: Account, amount: Micro, at: number): NewEvent {
  return {
    ...base(a, at, "simulated paper starting capital, chosen by the owner"),
    type: "deposit",
    contractId: null,
    side: null,
    quantity: null,
    price: null,
    amount: num(amount),
    venueRecordId: `paper:${a.id}:deposit`,
    links: null,
  };
}

/**
 * @param a the paper account
 * @param o the order filled
 * @param f the fill
 * @param seq the fill's number within the order
 * @returns the fill event and, when the fee is not zero, its fee event
 */
export function fillEvents(a: Account, o: Order, f: SimFill, seq: number): NewEvent[] {
  const cash = mul(f.quantity, f.price);
  const links = {
    ...(o.links ?? {}),
    paper: { orderId: o.id, mode: o.mode, settingsVersion: o.settingsVersion, rule: f.rule },
  };
  const what = `simulated ${f.liquidity} fill (${f.rule.replaceAll("_", " ")}), paper engine settings v${String(o.settingsVersion)}`;
  const fill: NewEvent = {
    ...base(a, f.at, what),
    type: "fill",
    contractId: f.contractId,
    side: f.side,
    quantity: num(f.quantity),
    price: num(f.price),
    amount: num(f.side === "buy" ? -cash : cash),
    venueRecordId: `paper:${o.id}:${String(seq)}`,
    links,
  };
  if (f.fee === ZERO) return [fill];
  const fee: NewEvent = {
    ...base(a, f.at, `simulated ${f.liquidity} fee, fee schedule v${String(f.feeVersion ?? 0)}`),
    type: "fee",
    contractId: f.contractId,
    side: f.side,
    quantity: num(f.quantity),
    price: null,
    amount: num(-f.fee),
    venueRecordId: `paper:${o.id}:${String(seq)}:fee`,
    links,
  };
  return [fill, fee];
}

export type Outcome =
  | { kind: "paid"; payout: Micro }
  | { kind: "void"; refund: "cost" | "mid"; mid: Micro | null };

/**
 * What a held paper position receives when its contract settles or voids: what a real position would.
 * @param a the paper account
 * @param contractId the contract
 * @param held contracts held
 * @param fillCost what the held contracts cost at their fill prices, fees excluded
 * @param out the venue's payout per contract, or the void and its refund rule
 * @param at when it was observed
 * @returns the event, or null when nothing is held or the refund cannot be valued
 */
export function settlementEvent(
  a: Account,
  contractId: string,
  held: Micro,
  fillCost: Micro,
  out: Outcome,
  at: number,
): NewEvent | null {
  if (held <= ZERO) return null;
  const amount =
    out.kind === "paid"
      ? mul(held, out.payout)
      : out.refund === "cost"
        ? fillCost
        : out.mid === null
          ? null
          : mul(held, out.mid);
  if (amount === null) return null;
  const why =
    out.kind === "paid"
      ? `settled at ${num(out.payout).toString()} a contract`
      : `voided: refund at ${out.refund}`;
  return {
    ...base(a, at, `simulated ${why}, as a real position would be`),
    type: out.kind === "paid" ? "settlement" : "refund",
    contractId,
    side: null,
    quantity: num(held),
    price: null,
    amount: num(amount),
    venueRecordId: `paper:${a.id}:${contractId}:${out.kind === "paid" ? "settlement" : "void"}`,
    links: null,
  };
}
