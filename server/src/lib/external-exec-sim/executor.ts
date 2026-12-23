/**
 * EXEC-05 — the order executor over simulated venues: idempotency keys,
 * the durable log, safe retries, timeout handling, cancellation,
 * reconciliation and the emergency stop.
 *
 * Rules:
 *  - **One order per key.** The intent is logged under its idempotency key
 *    before anything is sent, and the key is the venue's client order id.
 *    A repeat of a key never sends a second order: it returns the order's
 *    state, or resumes it.
 *  - **Retry only what is known not to exist.** After an outage (the venue
 *    was not reached) the same key is sent again. After a timeout the
 *    outcome is unknown, so the venue is asked first: an order found is
 *    adopted; only an order the venue says it does not hold is sent again;
 *    if the venue cannot be asked, the order stays `unknown` and nothing is
 *    sent.
 *  - **The venue is the record.** Fills are taken from the venue's feed and
 *    applied once per fill id; reconciliation reads every unconfirmed order
 *    back, and checks cash and positions against baseline + recorded fills.
 *  - **Limits before sending.** An order that would break a limit is
 *    refused and logged; it never reaches a venue.
 *  - **Emergency stop.** Logged first (so it survives a restart), then no
 *    new submission is accepted and every working order is cancelled.
 *    There is no resume in this module.
 *
 * SIMULATION ONLY: the executor refuses any venue that was not created by
 * `createSimulatedVenue`.
 */

import {
  apply,
  fold,
  isTerminal,
  isWorking,
  type ExecEvent,
  type ExecLogStore,
  type ExecState,
  type LocalOrder,
  type LocalStatus,
  type OrderIntent,
} from "./order-log.ts";
import { isSimulatedVenue } from "./sim-venue.ts";
import type { Clock, Micro, VenueExecutionAdapter, VenueFill, VenueOrder } from "./types.ts";
import { MAX_QTY, notionalMicro, PRICE_SCALE } from "./units.ts";

export interface ExecLimits {
  /** Most dollars (limit price × quantity) in one order. */
  readonly maxOrderNotionalMicro: Micro;
  /** Most orders working (or of unknown fate) at once. */
  readonly maxOpenOrders: number;
  /** Most dollars in the unfilled part of working orders, this one included. */
  readonly maxOpenNotionalMicro: Micro;
  /** Most contracts of one contract held plus working to buy, across venues. */
  readonly maxPositionContracts: bigint;
}

export interface ExecutorDeps {
  readonly clock: Clock;
  readonly log: ExecLogStore;
  readonly venues: readonly VenueExecutionAdapter[];
  /** The venues orders may be sent to. */
  readonly venueAllowlist: readonly string[];
  readonly limits: ExecLimits;
  /** Most submit attempts for one key in one call. */
  readonly maxAttempts: number;
}

export interface OrderView {
  readonly key: string;
  readonly status: LocalStatus;
  readonly attempts: number;
  readonly venueOrderId: string | null;
  readonly filledQty: bigint;
  readonly venueFilledQty: bigint;
  readonly rejectReason: string | null;
  readonly cancelRequested: boolean;
  readonly confirmed: boolean;
  readonly abandoned: string | null;
  readonly intent: OrderIntent;
}

export type SubmitOutcome =
  | { readonly accepted: true; readonly order: OrderView }
  | { readonly accepted: false; readonly key: string; readonly reason: string };

export interface Discrepancy {
  readonly code:
    | "duplicate_venue_order"
    | "orphan_venue_order"
    | "orphan_fill"
    | "fill_quantity_mismatch"
    | "limit_breach"
    | "overfill"
    | "balance_mismatch"
    | "venue_unreachable";
  readonly key: string | null;
  readonly detail: string;
}

export interface ReconcileReport {
  readonly venueId: string;
  /** Every venue call of the pass was answered. */
  readonly complete: boolean;
  /** Local orders whose state changed because of what the venue said. */
  readonly corrected: readonly string[];
  readonly newFills: number;
  readonly duplicateRecords: number;
  /** Null when balances could not be read or there is no baseline. */
  readonly balanced: boolean | null;
  readonly discrepancies: readonly Discrepancy[];
}

export interface StopReport {
  readonly reason: string;
  /** Orders confirmed not working at the venue after the stop. */
  readonly closed: readonly string[];
  /** Orders whose cancel could not be confirmed; call again or reconcile. */
  readonly unconfirmed: readonly string[];
}

const view = (o: LocalOrder): OrderView => ({
  key: o.key,
  status: o.status,
  attempts: o.attempts,
  venueOrderId: o.venueOrderId,
  filledQty: o.filledQty,
  venueFilledQty: o.venueFilledQty,
  rejectReason: o.rejectReason,
  cancelRequested: o.cancelRequested,
  confirmed: o.confirmed,
  abandoned: o.abandoned,
  intent: o.intent,
});

const sameIntent = (a: OrderIntent, b: OrderIntent): boolean =>
  a.venueId === b.venueId &&
  a.contractId === b.contractId &&
  a.side === b.side &&
  a.qty === b.qty &&
  a.limitPriceMicro === b.limitPriceMicro &&
  a.tif === b.tif;

export class Executor {
  readonly #d: ExecutorDeps;
  readonly #venues = new Map<string, VenueExecutionAdapter>();
  readonly #allow: ReadonlySet<string>;
  readonly #inflight = new Map<string, Promise<SubmitOutcome>>();
  #s: ExecState;

  /**
   * @param d the clock, the log (state is rebuilt from it), the simulated venues, the allowlist and the limits
   * @throws when a venue is not a simulator made by `createSimulatedVenue`
   */
  constructor(d: ExecutorDeps) {
    this.#d = d;
    this.#allow = new Set(d.venueAllowlist);
    for (const v of d.venues) {
      const mode: string = v.mode;
      if (mode !== "simulation" || !isSimulatedVenue(v))
        throw new Error(
          `venue ${v.venueId} is not a simulated venue; execution is simulation only`,
        );
      if (this.#venues.has(v.venueId)) throw new Error(`venue ${v.venueId} given twice`);
      this.#venues.set(v.venueId, v);
    }
    this.#s = fold(d.log.readAll());
  }

  // ── reads ──────────────────────────────────────────────────────────────

  get stopped(): boolean {
    return this.#s.stopped !== null;
  }

  order(key: string): OrderView | null {
    const o = this.#s.orders.get(key);
    return o ? view(o) : null;
  }

  orders(): OrderView[] {
    return [...this.#s.orders.values()].map(view);
  }

  blocked(): readonly { key: string; reason: string; at: number }[] {
    return [...this.#s.blocked];
  }

  /** The log this executor writes to. */
  get log(): ExecLogStore {
    return this.#d.log;
  }

  /** The state held in memory; equal to `fold(log)` at all times. */
  state(): ExecState {
    return this.#s;
  }

  /**
   * What the venue account should hold: the baseline plus every recorded fill.
   * @returns null when the venue has no baseline yet
   */
  expectedBalances(
    venueId: string,
  ): { cashMicro: Micro; positions: Record<string, bigint> } | null {
    const base = this.#s.baselines.get(venueId);
    if (!base) return null;
    let cash = base.cashMicro;
    const pos = new Map<string, bigint>(Object.entries(base.positions));
    for (const f of this.#s.fills.get(venueId) ?? []) {
      const gross = notionalMicro(f.priceMicro, f.qty);
      const held = pos.get(f.contractId) ?? 0n;
      if (f.side === "buy") {
        cash -= gross + f.feeMicro;
        pos.set(f.contractId, held + f.qty);
      } else {
        cash += gross - f.feeMicro;
        pos.set(f.contractId, held - f.qty);
      }
    }
    const positions: Record<string, bigint> = {};
    for (const k of [...pos.keys()].sort()) {
      const v = pos.get(k) ?? 0n;
      if (v !== 0n) positions[k] = v;
    }
    return { cashMicro: cash, positions };
  }

  // ── writes ─────────────────────────────────────────────────────────────

  /**
   * Record each venue's starting cash, positions and feed position. Must run
   * while the account is quiet, before the first order.
   * @returns the venues that could not be read (to retry)
   */
  async init(): Promise<string[]> {
    const failed: string[] = [];
    for (const [id, v] of this.#venues) {
      if (this.#s.baselines.has(id)) continue;
      const ev = await v.listEvents(0);
      const bal = await v.getBalances();
      if (!ev.ok || !bal.ok) {
        failed.push(id);
        continue;
      }
      this.#record({
        type: "baseline",
        venueId: id,
        cashMicro: bal.value.cashMicro,
        positions: bal.value.positions,
        cursor: ev.value.reduce((a, e) => Math.max(a, e.seq), 0),
        at: this.#now(),
      });
    }
    return failed;
  }

  /**
   * Place an order once. Calling again with the same key never places a
   * second order: it resumes or reports the first.
   * @param intent the order and its idempotency key
   */
  submit(intent: OrderIntent): Promise<SubmitOutcome> {
    const running = this.#inflight.get(intent.key);
    if (running) return running;
    const p = this.#submit(intent).finally(() => {
      this.#inflight.delete(intent.key);
    });
    this.#inflight.set(intent.key, p);
    return p;
  }

  /**
   * Ask the venue to cancel an order. The local state follows the venue's
   * answer; a fill the venue made before cancelling arrives with the feed.
   * @returns the order after the request, or null when the key is unknown
   */
  async cancel(key: string): Promise<OrderView | null> {
    const o = this.#s.orders.get(key);
    if (!o) return null;
    await this.#cancel(o);
    await this.#pullFills(o.intent.venueId);
    return view(o);
  }

  /**
   * Bring local state to the venue's: read back every unconfirmed order,
   * re-send cancels that are still owed, take new fills from the feed, and
   * check cash and positions against baseline + recorded fills.
   */
  async reconcile(): Promise<ReconcileReport[]> {
    const out: ReconcileReport[] = [];
    for (const id of this.#venues.keys()) out.push(await this.#reconcileVenue(id));
    return out;
  }

  /**
   * Halt: refuse new submissions from now on and cancel every working
   * order. Safe to call again to retry cancels that were not confirmed.
   */
  async emergencyStop(reason: string): Promise<StopReport> {
    if (!this.#s.stopped) this.#record({ type: "stop", reason, at: this.#now() });
    const closed: string[] = [];
    const unconfirmed: string[] = [];
    for (const o of [...this.#s.orders.values()]) {
      if (!isWorking(o.status) || o.status === "pending") continue;
      await this.#cancel(o);
      if (isWorking(o.status)) unconfirmed.push(o.key);
      else closed.push(o.key);
    }
    for (const [id, v] of this.#venues) {
      const open = await v.listOpenOrders();
      if (!open.ok) {
        unconfirmed.push(`venue:${id}`);
        continue;
      }
      for (const vo of open.value) {
        const local = this.#s.orders.get(vo.clientOrderId);
        if (local?.intent.venueId === id) continue;
        const res = await v.cancelOrder(vo.clientOrderId);
        if (!res.ok) unconfirmed.push(`venue:${id}:${vo.clientOrderId}`);
      }
      await this.#pullFills(id);
    }
    return { reason: this.#s.stopped?.reason ?? reason, closed, unconfirmed };
  }

  // ── internals ──────────────────────────────────────────────────────────

  #now(): number {
    return this.#d.clock.now();
  }

  #record(e: ExecEvent): void {
    this.#d.log.append(e);
    apply(this.#s, e);
  }

  #refusal(i: OrderIntent): string | null {
    if (this.#s.stopped) return "emergency_stop";
    if (i.userEligible === undefined || i.userEligible === null) return "eligibility_unknown";
    if (!i.userEligible) return "user_not_eligible";
    if (!this.#allow.has(i.venueId)) return "venue_not_on_allowlist";
    if (!this.#venues.has(i.venueId)) return "venue_unknown";
    if (!this.#s.baselines.has(i.venueId)) return "no_baseline";
    if (
      i.qty <= 0n ||
      i.qty > MAX_QTY ||
      i.limitPriceMicro <= 0n ||
      i.limitPriceMicro >= PRICE_SCALE
    )
      return "invalid_order";
    if (i.validUntil <= this.#now()) return "expired";
    const l = this.#d.limits;
    const notional = notionalMicro(i.limitPriceMicro, i.qty);
    if (notional > l.maxOrderNotionalMicro) return "limit:max_order_notional";
    const working = [...this.#s.orders.values()].filter((o) => isWorking(o.status) && !o.abandoned);
    if (working.length + 1 > l.maxOpenOrders) return "limit:max_open_orders";
    const openNotional = working.reduce(
      (a, o) => a + notionalMicro(o.intent.limitPriceMicro, o.intent.qty - o.filledQty),
      0n,
    );
    if (openNotional + notional > l.maxOpenNotionalMicro) return "limit:max_open_notional";
    if (i.side === "buy") {
      let held = 0n;
      for (const id of this.#venues.keys())
        held += this.expectedBalances(id)?.positions[i.contractId] ?? 0n;
      const buying = working
        .filter((o) => o.intent.side === "buy" && o.intent.contractId === i.contractId)
        .reduce((a, o) => a + (o.intent.qty - o.filledQty), 0n);
      if (held + buying + i.qty > l.maxPositionContracts) return "limit:max_position";
    }
    return null;
  }

  async #submit(intent: OrderIntent): Promise<SubmitOutcome> {
    const existing = this.#s.orders.get(intent.key);
    if (existing) {
      if (!sameIntent(existing.intent, intent))
        return this.#block(intent.key, "key_reused_for_a_different_order");
      if (!isTerminal(existing.status) && existing.status !== "open" && !existing.abandoned)
        await this.#drive(existing);
      return { accepted: true, order: view(existing) };
    }
    const why = this.#refusal(intent);
    if (why !== null) return this.#block(intent.key, why);
    this.#record({ type: "intent", key: intent.key, intent, at: this.#now() });
    const o = this.#s.orders.get(intent.key);
    if (!o) throw new Error("intent not recorded");
    await this.#drive(o);
    return { accepted: true, order: view(o) };
  }

  #block(key: string, reason: string): SubmitOutcome {
    this.#record({ type: "blocked", key, reason, at: this.#now() });
    return { accepted: false, key, reason };
  }

  /** Send, retry and resolve one order until its fate is known or nothing more can safely be done. */
  async #drive(o: LocalOrder): Promise<void> {
    const venue = this.#venues.get(o.intent.venueId);
    if (!venue) return;
    let sends = 0;
    while (sends < this.#d.maxAttempts) {
      if (o.status === "unknown") {
        // Never send again while an earlier attempt may have placed the order.
        const r = await this.#resolve(o, venue);
        if (r !== "absent") break;
      }
      if (o.status !== "pending" && o.status !== "not_placed") break;
      if (this.#s.stopped) {
        this.#record({ type: "abandoned", key: o.key, reason: "emergency_stop", at: this.#now() });
        break;
      }
      if (o.intent.validUntil <= this.#now()) {
        this.#record({ type: "abandoned", key: o.key, reason: "expired", at: this.#now() });
        break;
      }
      sends += 1;
      this.#record({ type: "attempt", key: o.key, attempt: o.attempts + 1, at: this.#now() });
      const res = await venue.submitOrder({
        clientOrderId: o.key,
        contractId: o.intent.contractId,
        side: o.intent.side,
        qty: o.intent.qty,
        limitPriceMicro: o.intent.limitPriceMicro,
        tif: o.intent.tif,
      });
      if (res.ok) this.#adopt(o, res.value.order, false);
      else if (res.error === "outage")
        this.#record({ type: "not_sent", key: o.key, at: this.#now() });
      else this.#record({ type: "timed_out", key: o.key, at: this.#now() });
    }
    if (o.status === "unknown") await this.#resolve(o, venue);
    // A stop that arrived while the order was in flight still closes it.
    if (this.#s.stopped && o.status === "open") await this.#cancel(o);
    await this.#pullFills(o.intent.venueId);
  }

  /** Ask the venue what it holds under the key and take its answer. */
  async #resolve(
    o: LocalOrder,
    venue: VenueExecutionAdapter,
  ): Promise<"found" | "absent" | "unresolved"> {
    const res = await venue.findOrders(o.key);
    if (!res.ok) return "unresolved";
    const first = res.value.at(0);
    if (!first) {
      this.#record({ type: "absent", key: o.key, at: this.#now() });
      return "absent";
    }
    this.#adopt(o, first, true);
    return "found";
  }

  #adopt(o: LocalOrder, vo: VenueOrder, confirmed: boolean): void {
    if (o.venueOrderId !== vo.venueOrderId)
      this.#record({ type: "acked", key: o.key, venueOrderId: vo.venueOrderId, at: this.#now() });
    const final = confirmed && vo.status !== "open";
    if (
      o.status !== vo.status ||
      o.venueFilledQty !== vo.filledQty ||
      o.rejectReason !== vo.rejectReason ||
      (final && !o.confirmed)
    ) {
      this.#record({
        type: "venue_state",
        key: o.key,
        status: vo.status,
        venueFilledQty: vo.filledQty,
        rejectReason: vo.rejectReason,
        confirmed,
        at: this.#now(),
      });
    }
  }

  async #cancel(o: LocalOrder): Promise<void> {
    const venue = this.#venues.get(o.intent.venueId);
    if (!venue) return;
    if (o.status === "unknown") await this.#resolve(o, venue);
    if (o.status !== "open") return;
    if (!o.cancelRequested) this.#record({ type: "cancel_requested", key: o.key, at: this.#now() });
    const res = await venue.cancelOrder(o.key);
    if (!res.ok) return;
    // The answer is not final: a fill made before the cancel shows only in the feed and on read-back.
    if (res.value.order) this.#adopt(o, res.value.order, false);
    else await this.#resolve(o, venue);
  }

  /** Take new records from the venue's feed; each fill id is applied once. */
  async #pullFills(venueId: string): Promise<{ ok: boolean; fresh: number; repeats: number }> {
    const venue = this.#venues.get(venueId);
    const cursor = this.#s.cursors.get(venueId);
    if (!venue || cursor === undefined) return { ok: false, fresh: 0, repeats: 0 };
    const res = await venue.listEvents(cursor);
    if (!res.ok) return { ok: false, fresh: 0, repeats: 0 };
    let fresh = 0;
    let repeats = 0;
    let last = cursor;
    const acks = new Set<string>();
    for (const e of res.value) {
      last = Math.max(last, e.seq);
      if (e.type === "ack") {
        if (acks.has(e.venueOrderId)) repeats += 1;
        acks.add(e.venueOrderId);
        continue;
      }
      const f: VenueFill = e.fill;
      if (this.#s.fillIds.get(venueId)?.has(f.fillId)) {
        repeats += 1;
        continue;
      }
      const local = this.#s.orders.get(f.clientOrderId);
      const key = local?.intent.venueId === venueId ? f.clientOrderId : null;
      this.#record({ type: "fill", venueId, key, fill: f, at: this.#now() });
      fresh += 1;
    }
    if (last !== cursor) this.#record({ type: "cursor", venueId, seq: last, at: this.#now() });
    return { ok: true, fresh, repeats };
  }

  async #reconcileVenue(venueId: string): Promise<ReconcileReport> {
    const venue = this.#venues.get(venueId);
    const discrepancies: Discrepancy[] = [];
    const corrected: string[] = [];
    let complete = true;
    const note = (code: Discrepancy["code"], key: string | null, detail: string) =>
      discrepancies.push({ code, key, detail });
    if (!venue)
      return {
        venueId,
        complete: false,
        corrected,
        newFills: 0,
        duplicateRecords: 0,
        balanced: null,
        discrepancies,
      };
    const mine = [...this.#s.orders.values()].filter((o) => o.intent.venueId === venueId);
    for (const o of mine) {
      if (o.attempts === 0 || o.confirmed) continue;
      const res = await venue.findOrders(o.key);
      if (!res.ok) {
        complete = false;
        note("venue_unreachable", o.key, res.detail);
        continue;
      }
      const live = res.value.filter((x) => x.status !== "rejected");
      if (live.length > 1)
        note("duplicate_venue_order", o.key, `${String(live.length)} venue orders under one key`);
      const first = res.value.at(0);
      const before = o.status;
      if (!first) this.#record({ type: "absent", key: o.key, at: this.#now() });
      else this.#adopt(o, first, true);
      if (o.status !== before) corrected.push(o.key);
      if (o.status === "open" && (o.cancelRequested || this.#s.stopped)) {
        await this.#cancel(o);
        const again = await venue.findOrders(o.key);
        const now = again.ok ? again.value.at(0) : undefined;
        if (now) this.#adopt(o, now, true);
        else complete = false;
      }
    }
    const open = await venue.listOpenOrders();
    if (!open.ok) {
      complete = false;
      note("venue_unreachable", null, open.detail);
    } else
      for (const vo of open.value) {
        const local = this.#s.orders.get(vo.clientOrderId);
        if (local?.intent.venueId === venueId) continue;
        note(
          "orphan_venue_order",
          vo.clientOrderId,
          `venue order ${vo.venueOrderId} has no local intent`,
        );
        if (this.#s.stopped) await venue.cancelOrder(vo.clientOrderId);
      }
    const pulled = await this.#pullFills(venueId);
    if (!pulled.ok) {
      complete = false;
      note("venue_unreachable", null, "the record feed could not be read");
    }
    for (const f of this.#s.fills.get(venueId) ?? []) {
      const local = this.#s.orders.get(f.clientOrderId);
      if (local?.intent.venueId !== venueId) {
        note("orphan_fill", f.clientOrderId, `fill ${f.fillId} matches no local order`);
        continue;
      }
      const lim = local.intent.limitPriceMicro;
      if (f.side === "buy" ? f.priceMicro > lim : f.priceMicro < lim)
        note(
          "limit_breach",
          local.key,
          `fill ${f.fillId} at ${String(f.priceMicro)} beyond the limit`,
        );
    }
    for (const o of mine) {
      if (o.filledQty > o.intent.qty)
        note("overfill", o.key, `${String(o.filledQty)} filled of ${String(o.intent.qty)}`);
      if (pulled.ok && o.confirmed && o.filledQty !== o.venueFilledQty)
        note(
          "fill_quantity_mismatch",
          o.key,
          `fills add to ${String(o.filledQty)}; the venue's order says ${String(o.venueFilledQty)}`,
        );
    }
    let balanced: boolean | null = null;
    const expected = this.expectedBalances(venueId);
    const bal = await venue.getBalances();
    if (!bal.ok) {
      complete = false;
      note("venue_unreachable", null, bal.detail);
    } else if (expected && pulled.ok) {
      const keys = new Set([
        ...Object.keys(expected.positions),
        ...Object.keys(bal.value.positions),
      ]);
      const diffs = [...keys]
        .sort()
        .filter((k) => (expected.positions[k] ?? 0n) !== (bal.value.positions[k] ?? 0n));
      balanced = expected.cashMicro === bal.value.cashMicro && diffs.length === 0;
      if (!balanced)
        note(
          "balance_mismatch",
          null,
          `cash expected ${String(expected.cashMicro)}, venue ${String(bal.value.cashMicro)}; positions differ in [${diffs.join(", ")}]`,
        );
    }
    return {
      venueId,
      complete,
      corrected,
      newFills: pulled.fresh,
      duplicateRecords: pulled.repeats,
      balanced,
      discrepancies,
    };
  }
}
