/**
 * EXEC-05 — the order executor over simulated venues: idempotency keys,
 * the durable log, safe retries, timeout handling, cancellation,
 * reconciliation and the emergency stop.
 *
 * Rules:
 *  - **One order per key.** The intent is logged under its idempotency key
 *    before anything is sent, and the key is the venue's client order id.
 *    A repeat of a key never sends a second order: it returns the order's
 *    state, or resumes it. The intent is copied and frozen on entry, so the
 *    caller cannot change what was logged.
 *  - **Every check before every send.** The stop, eligibility (exactly
 *    `true`, as passed on this call), the allowlist, expiry and every limit
 *    are checked immediately before each send, a first one or a resumed one.
 *    An order that fails is not sent; the refusal is logged.
 *  - **Retry only what is known not to exist.** After an outage (the venue
 *    was not reached) the same key is sent again. After a timeout the
 *    outcome is unknown, so the venue is asked first: an order found is
 *    adopted, after its parameters are checked against the intent. An order
 *    the venue says it does not hold may still land later, so it is sent
 *    again only on a venue with unique client order ids (where a late
 *    arrival is the same order); elsewhere it is abandoned. If the venue
 *    cannot be asked, the order stays `unknown` and nothing is sent.
 *  - **The venue is the record.** Fills are taken from the venue's feed and
 *    applied once per fill id; reconciliation reads every order that is not
 *    finished and read back, and checks cash and positions against baseline
 *    + recorded fills.
 *  - **Limits count the worst case.** Until an order is finished and its
 *    fills are known, its whole quantity counts: an unread fill feed, a
 *    cancel answer or a request that may still land never makes room.
 *    An order whose send timed out and that the venue never showed keeps
 *    its share of the limits for good: nothing can prove it will not land.
 *    Reconciliation reports each one as `may_still_land` on every pass and
 *    the stop report lists it. Releasing that share needs an authorized
 *    write-off procedure; none exists, and this module has no way to do it.
 *  - **The policy's limits, always.** Every buy is also held to the risk
 *    policy in force (`policy-limits.ts`): per position, per day, per week
 *    and in total, as shares of the cash the venue accounts started with.
 *    `limits` are the caller's own and apply beside them, so a caller can
 *    only be stricter. The per-game and per-team limits need the games, which
 *    an order does not carry: the router's exposure check applies them.
 *    The capital is the simulated starting cash of the allowlisted venues
 *    recorded before the first order, not equity: gains and losses do not
 *    move it. What is spent and held counts on every venue in the log. A
 *    refused order is not a first order: it does not fix the capital. The
 *    allowlist is the one given at each start and is not in the log, so
 *    starting again with another one changes the capital, and with it every
 *    limit. Loss limits and drawdown responses are not applied.
 *  - **A venue's faults make room for nothing.** A fill dated in the future
 *    counts against every day and week until its date has passed, so a venue
 *    clock far ahead can stop all buying for that long. A feed record that
 *    cannot be read is read again, with everything after it, on every pass
 *    (one that does not say its place in the feed can be missed: `feed.ts`).
 *  - **An order need not come from the router.** The executor takes any
 *    intent and cannot tell a routed one. It also counts each contract id
 *    apart: equivalent contracts are put together only by the router. Two
 *    routes decided from one snapshot can each pass and together break a
 *    limit. Whatever activates this must submit only routed plans, each
 *    decided against an account snapshot taken after the last one was sent.
 *  - **The log is trusted for its order of events.** Each event is checked
 *    (`order-log.ts`); that the events of a log follow from each other is not.
 *  - **Emergency stop.** From the call on no new submission is accepted,
 *    every working order is cancelled, and every order open at the venue that
 *    the executor does not hold as open is cancelled too. The stop is logged
 *    first, and once logged it survives a restart. If the log cannot be
 *    written this executor is stopped all the same, reports
 *    `log:stop_not_recorded`, and tries again on every stop call and before
 *    any other event: an executor started from the log before that succeeds
 *    does not know of the stop. There is no resume in this module, and `state()` is a
 *    copy: nothing handed out can clear the stop.
 *
 * SIMULATION ONLY: the executor refuses any venue that was not created by
 * `createSimulatedVenue`.
 */

import {
  apply,
  cloneState,
  copyEvent,
  fold,
  isSettled,
  isLogTime,
  isTerminal,
  isVenueStatus,
  maybeLive,
  mayStillLand,
  snapshotIntent,
  type ExecEvent,
  type ExecLogStore,
  type ExecState,
  type LocalOrder,
  type LocalStatus,
  type OrderIntent,
} from "./order-log.ts";
import { readFeed, type UnreadableRecord } from "./feed.ts";
import { capsOf, committedPolicy, policyLimitsAt } from "./policy-limits.ts";
import { isSimulatedVenue } from "./sim-venue.ts";
import type { Clock, Micro, VenueExecutionAdapter, VenueFill, VenueOrder } from "./types.ts";
import { MAX_QTY, minBig, notionalMicro, PRICE_SCALE, worstBuyMicro } from "./units.ts";

/**
 * The caller's own limits, applied beside the risk policy's: they can stop
 * an order the policy allows, never the reverse. The two dollar limits may
 * be null (none of the caller's own). The other two are SIMULATION SETTINGS:
 * the policy holds no such limit, so the caller must give one and none is
 * assumed.
 */
export interface ExecLimits {
  /** Most dollars (limit price × quantity) in one order. */
  readonly maxOrderNotionalMicro: Micro | null;
  /** Simulation setting. Most orders working (or of unknown fate) at once. */
  readonly maxOpenOrders: number;
  /** Most dollars in the unfilled part of working orders, this one included. */
  readonly maxOpenNotionalMicro: Micro | null;
  /** Simulation setting. Most contracts of one contract held plus working to buy, across venues. */
  readonly maxPositionContracts: bigint;
}

export interface ExecutorDeps {
  readonly clock: Clock;
  readonly log: ExecLogStore;
  readonly venues: readonly VenueExecutionAdapter[];
  /** The venues orders may be sent to. */
  readonly venueAllowlist: readonly string[];
  readonly limits: ExecLimits;
  /** Simulation setting. Most submit attempts for one key in one call. A whole number, one or more. */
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
  /** The request may still land at the venue although the venue did not hold it when asked. */
  readonly mayStillLand: boolean;
  readonly intent: OrderIntent;
}

/**
 * `accepted: true`: the order is recorded and was sent, or can still be
 * sent by calling again. `accepted: false`: this call sent nothing and the
 * reason says why; `order` is present when a recorded order exists under
 * the key (an order that was abandoned, or whose resumed send was refused).
 */
export type SubmitOutcome =
  | { readonly accepted: true; readonly order: OrderView }
  | {
      readonly accepted: false;
      readonly key: string;
      readonly reason: string;
      readonly order?: OrderView;
    };

export interface Discrepancy {
  readonly code:
    | "duplicate_venue_order"
    | "orphan_venue_order"
    | "orphan_fill"
    | "venue_order_mismatch"
    | "fill_quantity_mismatch"
    | "limit_breach"
    | "overfill"
    | "balance_mismatch"
    | "may_still_land"
    | "unreadable_record"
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
  /**
   * Orders whose request timed out and that the venue did not hold when
   * asked. One may still land; if it does, the next stop call or reconcile
   * cancels it. Calling again does not empty this list.
   */
  readonly mayStillLand: readonly string[];
}

/** Why an order was abandoned when the venue held a different order under its key. */
const MISMATCH = "venue_order_mismatch";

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
  mayStillLand: mayStillLand(o),
  intent: o.intent,
});

const sameIntent = (a: OrderIntent, b: OrderIntent): boolean =>
  a.venueId === b.venueId &&
  a.contractId === b.contractId &&
  a.side === b.side &&
  a.qty === b.qty &&
  a.limitPriceMicro === b.limitPriceMicro &&
  a.tif === b.tif;

/** Whether a venue order is the order an intent asked for. */
const isOrderOf = (i: OrderIntent, vo: VenueOrder): boolean =>
  vo.clientOrderId === i.key &&
  vo.contractId === i.contractId &&
  vo.side === i.side &&
  vo.qty === i.qty &&
  vo.limitPriceMicro === i.limitPriceMicro &&
  vo.tif === i.tif;

/** Eligibility is the caller's flag and must be exactly `true`; anything else is a refusal. */
const ineligible = (i: OrderIntent): string | null => {
  const flag: unknown = i.userEligible;
  if (flag === undefined || flag === null) return "eligibility_unknown";
  return flag === true ? null : "user_not_eligible";
};

const pos = (x: bigint): bigint => (x > 0n ? x : 0n);

/**
 * The most a buy order can still add to the position beyond its recorded
 * fills. Finished and exactly known: what the venue's record shows that the
 * feed has not delivered yet. Otherwise, while it is or may be live, or
 * finished only by a cancel answer: all of its unfilled quantity.
 */
const unrecordedBuy = (o: LocalOrder): bigint => {
  if (isSettled(o)) return pos(o.venueFilledQty - o.filledQty);
  if (isTerminal(o.status) || maybeLive(o)) return pos(o.intent.qty - o.filledQty);
  return 0n;
};

const DAY = 86_400_000;

const atVenueOrUnknown = (o: LocalOrder): boolean => o.status === "unknown" || o.status === "open";

/** Text for any value. A value that cannot be turned into text must not stop what is being recorded. */
const textOf = (x: unknown): string => {
  try {
    return String(x);
  } catch {
    return "(not text)";
  }
};
const message = (e: unknown): string => (e instanceof Error ? e.message : textOf(e));

function checkedSettings(d: ExecutorDeps): {
  limits: ExecLimits;
  maxAttempts: number;
  allow: ReadonlySet<string>;
} {
  const bad = (what: string): never => {
    throw new Error(`executor settings: ${what}`);
  };
  if (typeof d.clock.now !== "function") bad("a clock is required");
  // Each setting is read once; only the values read here are checked and used.
  const maxAttempts: unknown = d.maxAttempts;
  if (
    typeof maxAttempts !== "number" ||
    !Number.isInteger(maxAttempts) ||
    maxAttempts < 1 ||
    maxAttempts > 100
  )
    return bad("maxAttempts must be a whole number from 1 to 100");
  const { maxOrderNotionalMicro, maxOpenOrders, maxOpenNotionalMicro, maxPositionContracts } =
    d.limits as Record<keyof ExecLimits, unknown>;
  if (typeof maxOpenOrders !== "number" || !Number.isInteger(maxOpenOrders) || maxOpenOrders < 0)
    return bad("maxOpenOrders must be a whole number, zero or more");
  const amount = (x: unknown, name: string): bigint =>
    typeof x === "bigint" && x >= 0n ? x : bad(`${name} must be a bigint, zero or more`);
  const allow = Array.from(d.venueAllowlist, (x: unknown) =>
    typeof x === "string" ? x : bad("the allowlist must hold venue ids"),
  );
  return {
    limits: Object.freeze({
      maxOrderNotionalMicro:
        maxOrderNotionalMicro === null
          ? null
          : amount(maxOrderNotionalMicro, "maxOrderNotionalMicro"),
      maxOpenOrders,
      maxOpenNotionalMicro:
        maxOpenNotionalMicro === null ? null : amount(maxOpenNotionalMicro, "maxOpenNotionalMicro"),
      maxPositionContracts: amount(maxPositionContracts, "maxPositionContracts"),
    }),
    maxAttempts,
    allow: new Set(allow),
  };
}

/** One read of a venue's record feed. */
interface Pull {
  readonly ok: boolean;
  readonly fresh: number;
  readonly repeats: number;
  readonly unreadable: readonly UnreadableRecord[];
}

export class Executor {
  readonly #d: Pick<ExecutorDeps, "clock" | "log">;
  readonly #limits: ExecLimits;
  readonly #maxAttempts: number;
  readonly #venues = new Map<string, VenueExecutionAdapter>();
  readonly #allow: ReadonlySet<string>;
  /** The risk policy as committed, read here: a caller cannot give another one. */
  readonly #policy = committedPolicy();
  readonly #inflight = new Map<string, { intent: OrderIntent; promise: Promise<SubmitOutcome> }>();
  readonly #pulls = new Map<string, Promise<unknown>>();
  /** The last feed record looked at, by venue: ahead of the logged position while a record cannot be read. */
  readonly #readTo = new Map<string, number>();
  #s: ExecState;
  /** A stop in force that the log does not hold yet, because writing it failed. */
  #unlogged: ExecEvent | null = null;

  /**
   * @param d the clock, the log (state is rebuilt from it), the simulated venues, the allowlist and the limits
   * @throws when a venue is not a simulator made by `createSimulatedVenue`, a setting is not a usable
   *   number, or a venue the log knows is not among those given
   */
  constructor(d: ExecutorDeps) {
    const settings = checkedSettings(d);
    // Not the caller's object: replacing its clock or log afterwards changes nothing.
    this.#d = Object.freeze({ clock: d.clock, log: d.log });
    this.#limits = settings.limits;
    this.#maxAttempts = settings.maxAttempts;
    this.#allow = settings.allow;
    for (const v of d.venues) {
      const mode: string = v.mode;
      if (mode !== "simulation" || !isSimulatedVenue(v))
        throw new Error(
          `venue ${v.venueId} is not a simulated venue; execution is simulation only`,
        );
      if (this.#venues.has(v.venueId)) throw new Error(`venue ${v.venueId} given twice`);
      this.#venues.set(v.venueId, v);
    }
    const events = this.#d.log.readAll();
    this.#s = fold(events);
    // Without the venue, what was spent and is held there could not be read back or priced.
    for (const id of this.#logged())
      if (!this.#venues.has(id))
        throw new Error(`the log holds venue ${id}, which was not given; nothing can be sent`);
    for (const { at } of events) if (isLogTime(at) && at > this.#lastAt) this.#lastAt = at;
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
    return this.#s.blocked.map((b) => ({ ...b }));
  }

  /** The log this executor writes to. */
  get log(): ExecLogStore {
    return this.#d.log;
  }

  /**
   * A copy of the state held in memory, which equals `fold(log)` except
   * while a stop could not be logged. Changing the copy changes nothing in the executor: in particular
   * it cannot clear the stop.
   */
  state(): ExecState {
    return cloneState(this.#s);
  }

  /**
   * What the venue account should hold: the baseline plus every recorded fill.
   * @returns null when the venue has no baseline yet
   */
  expectedBalances(
    venueId: string,
  ): { cashMicro: Micro; positions: Record<string, bigint> } | null {
    if (!this.#s.baselines.has(venueId)) return null;
    const b = this.#holdings(venueId);
    // Own properties only: a contract id such as "__proto__" stays data.
    const positions = Object.fromEntries(
      [...b.held].filter(([, v]) => v !== 0n).sort(([x], [y]) => (x < y ? -1 : 1)),
    );
    return { cashMicro: b.cashMicro, positions };
  }

  /** Every venue the log holds anything for: what limits are counted over, whatever was configured. */
  #logged(): string[] {
    const s = this.#s;
    const ordered = [...s.orders.values()].map((o) => o.intent.venueId);
    return [...new Set([...s.baselines.keys(), ...s.fills.keys(), ...ordered])];
  }

  #holdings(venueId: string): { cashMicro: Micro; held: ReadonlyMap<string, bigint> } {
    const base = this.#s.baselines.get(venueId);
    let cash = base?.cashMicro ?? 0n;
    const held = new Map<string, bigint>(Object.entries(base?.positions ?? {}));
    for (const f of this.#s.fills.get(venueId) ?? []) {
      const gross = notionalMicro(f.priceMicro, f.qty);
      const had = held.get(f.contractId) ?? 0n;
      if (f.side === "buy") {
        cash -= gross + f.feeMicro;
        held.set(f.contractId, had + f.qty);
      } else {
        cash += gross - f.feeMicro;
        held.set(f.contractId, had - f.qty);
      }
    }
    return { cashMicro: cash, held };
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
      // Another call may have recorded it while this one waited: a second baseline is never written.
      if (this.#s.baselines.has(id)) continue;
      this.#record({
        type: "baseline",
        venueId: id,
        cashMicro: bal.value.cashMicro,
        positions: Object.freeze({ ...bal.value.positions }),
        cursor: ev.value.reduce((a, e) => Math.max(a, e.seq), 0),
        at: this.#now(),
      });
    }
    return failed;
  }

  /**
   * Place an order once. Calling again with the same key never places a
   * second order: it resumes or reports the first, and a resumed send passes
   * every check again with this call's eligibility flag.
   * @param intent the order and its idempotency key (copied; later changes to the object have no effect)
   */
  submit(intent: OrderIntent): Promise<SubmitOutcome> {
    try {
      const i = snapshotIntent(intent);
      if (!i) {
        let key: unknown = "";
        try {
          key = (intent as { key?: unknown } | null)?.key;
        } catch {
          // A key that throws when read is no key; the refusal is still logged.
        }
        return Promise.resolve(this.#block(typeof key === "string" ? key : "", "invalid_order"));
      }
      const running = this.#inflight.get(i.key);
      if (running) {
        // The call in flight answers this one only if it is the same order from an eligible caller.
        if (!sameIntent(running.intent, i))
          return Promise.resolve(this.#block(i.key, "key_reused_for_a_different_order"));
        const why = ineligible(i);
        if (why !== null) return Promise.resolve(this.#block(i.key, why));
        return running.promise;
      }
      const promise = this.#submit(i).finally(() => {
        this.#inflight.delete(i.key);
      });
      this.#inflight.set(i.key, { intent: i, promise });
      return promise;
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(message(e)));
    }
  }

  /**
   * Ask the venue to cancel an order. The request is logged before the venue
   * is called, whatever the order's state: an order of unknown fate is
   * cancelled as soon as it is found, and an order not yet placed is never
   * sent. The local state follows the venue's read-back; a fill the venue
   * made before cancelling arrives with the feed.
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
   * Bring local state to the venue's: read back every order that is not
   * finished and confirmed, re-send cancels that are still owed, flag (and,
   * when stopped, cancel) every open venue order the executor does not hold
   * as open, take new fills from the feed, and check cash and positions
   * against baseline + recorded fills.
   */
  async reconcile(): Promise<ReconcileReport[]> {
    const out: ReconcileReport[] = [];
    for (const id of this.#venues.keys()) {
      try {
        out.push(await this.#reconcileVenue(id));
      } catch (e) {
        // One venue's failure does not stop the others from being reconciled.
        out.push({
          venueId: id,
          complete: false,
          corrected: [],
          newFills: 0,
          duplicateRecords: 0,
          balanced: null,
          discrepancies: [{ code: "venue_unreachable", key: null, detail: message(e) }],
        });
      }
    }
    return out;
  }

  /**
   * Halt: refuse new submissions from now on, abandon every order not yet
   * placed, cancel every working order, and cancel every order open at a
   * venue that is not held here as open. Safe to call again to retry cancels
   * that were not confirmed and a log write that failed. An error on one order or venue is reported as
   * unconfirmed and does not stop the rest.
   */
  async emergencyStop(reason: string): Promise<StopReport> {
    const closed: string[] = [];
    const unconfirmed: string[] = [];
    const mayLand: string[] = [];
    const errored = new Set<string>();
    if (!this.#s.stopped) {
      // Stored as text, whatever was passed: the state holds no object a caller can change.
      const given: unknown = reason;
      const e = copyEvent({ type: "stop", reason: textOf(given), at: this.#now() });
      // The stop takes effect in memory even if it cannot be written.
      apply(this.#s, e);
      this.#unlogged = e;
    }
    this.#logStop();
    // Reported when this call could not write it at first, also if a later event of the call then
    // carried it into the log: the next call confirms it.
    if (this.#unlogged) unconfirmed.push("log:stop_not_recorded");
    for (const o of [...this.#s.orders.values()]) {
      try {
        if ((o.status === "pending" || o.status === "not_placed") && o.abandoned === null)
          this.#record({
            type: "abandoned",
            key: o.key,
            reason: "emergency_stop",
            at: this.#now(),
          });
        if (o.status === "unknown" || o.status === "open") {
          await this.#cancel(o);
          if (atVenueOrUnknown(o)) unconfirmed.push(o.key);
          else if (mayStillLand(o)) mayLand.push(o.key);
          else closed.push(o.key);
        } else if (mayStillLand(o)) mayLand.push(o.key);
      } catch {
        errored.add(o.key);
        unconfirmed.push(o.key);
      }
    }
    for (const [id, v] of this.#venues) {
      try {
        const open = await v.listOpenOrders();
        if (!open.ok) {
          unconfirmed.push(`venue:${id}`);
          continue;
        }
        for (const vo of open.value) {
          const local = this.#s.orders.get(vo.clientOrderId);
          // Held here as this very order and still open: its cancel was sent above and is reported
          // there. (If that step failed with an error, no cancel was sent: it is sent here.)
          if (
            local?.intent.venueId === id &&
            local.status === "open" &&
            local.venueOrderId === vo.venueOrderId &&
            !errored.has(local.key)
          )
            continue;
          const res = await v.withdrawOrder(vo.clientOrderId);
          if (!res.ok) unconfirmed.push(`venue:${id}:${vo.clientOrderId}`);
        }
        await this.#pullFills(id);
      } catch {
        unconfirmed.push(`venue:${id}`);
      }
    }
    return {
      reason: this.#s.stopped?.reason ?? "",
      closed,
      unconfirmed,
      mayStillLand: mayLand,
    };
  }

  // ── internals ──────────────────────────────────────────────────────────

  /** The latest time the clock gave that the log can hold. */
  #lastAt = 0;

  /**
   * The time an event is logged at. A clock that gives no usable time must
   * not keep a stop or a refusal out of the log: the last usable time is
   * written instead. Whether an order is still valid is never judged by it.
   */
  #now(): number {
    const t = this.#clock();
    if (t !== null) this.#lastAt = t;
    return this.#lastAt;
  }

  /** The clock's time, or null when it throws or gives no usable one. */
  #clock(): number | null {
    try {
      const t: unknown = this.#d.clock.now();
      return isLogTime(t) ? t : null;
    } catch {
      return null;
    }
  }

  /**
   * Write a stop the log does not hold yet. A failure is not thrown: the stop
   * stays owed, is tried again before the next event, and is in every stop report.
   */
  #logStop(): void {
    if (!this.#unlogged) return;
    try {
      this.#d.log.append(this.#unlogged);
      this.#unlogged = null;
    } catch {
      // Still owed.
    }
  }

  #record(given: ExecEvent): void {
    // Checked before it is written: a malformed event reaches neither the log nor the state.
    const e = copyEvent(given);
    // A stop that is owed goes first. If only the stop is refused, a cancel is still worth recording.
    this.#logStop();
    this.#d.log.append(e);
    apply(this.#s, e);
  }

  /**
   * Every check an order must pass immediately before it is sent.
   * @param i the order (its `userEligible` must be exactly true)
   * @param self the key of the recorded order being resumed, left out of the limit sums; null for a new order
   * @returns the reason it may not be sent, or null
   */
  #refusal(i: OrderIntent, self: string | null): string | null {
    if (this.#s.stopped) return "emergency_stop";
    const flag = ineligible(i);
    if (flag !== null) return flag;
    if (!this.#allow.has(i.venueId)) return "venue_not_on_allowlist";
    if (!this.#venues.has(i.venueId)) return "venue_unknown";
    if (!this.#s.baselines.has(i.venueId)) return "no_baseline";
    if (
      i.qty <= 0n ||
      i.qty > MAX_QTY ||
      i.limitPriceMicro <= 0n ||
      i.limitPriceMicro >= PRICE_SCALE ||
      !Number.isFinite(i.validUntil)
    )
      return "invalid_order";
    const now = this.#clock();
    // A clock that gives no time cannot show that the order is still valid.
    if (now === null) return "clock_invalid";
    if (!(i.validUntil > now)) return "expired";
    const l = this.#limits;
    const notional = notionalMicro(i.limitPriceMicro, i.qty);
    if (l.maxOrderNotionalMicro !== null && notional > l.maxOrderNotionalMicro)
      return "limit:max_order_notional";
    const others = [...this.#s.orders.values()].filter((o) => o.key !== self);
    const working = others.filter(maybeLive);
    if (working.length + 1 > l.maxOpenOrders) return "limit:max_open_orders";
    const openNotional = working.reduce(
      (a, o) => a + notionalMicro(o.intent.limitPriceMicro, pos(o.intent.qty - o.filledQty)),
      0n,
    );
    if (l.maxOpenNotionalMicro !== null && openNotional + notional > l.maxOpenNotionalMicro)
      return "limit:max_open_notional";
    if (i.side === "buy") {
      let held = 0n;
      for (const id of this.#logged()) held += this.#holdings(id).held.get(i.contractId) ?? 0n;
      // Recorded fills, plus everything other buys may still add that the feed has not delivered.
      const unrecorded = others
        .filter((o) => o.intent.side === "buy" && o.intent.contractId === i.contractId)
        .reduce((a, o) => a + unrecordedBuy(o), 0n);
      if (held + unrecorded + i.qty > l.maxPositionContracts) return "limit:max_position";
      return this.#policyRefusal(i, others, now);
    }
    return null;
  }

  /**
   * The risk policy's limits on a buy, in dollars paid with fees, counting
   * the worst case: everything this and other buys may still add counts at the
   * most it can cost (`worstBuyMicro`), and as bought today. Counted over every
   * venue in the log.
   * @returns the reason it may not be sent, or null
   */
  #policyRefusal(i: OrderIntent, others: readonly LocalOrder[], now: number): string | null {
    const ids = this.#logged();
    // Cash only: what a starting position is worth is not known, so it adds no room. And only what
    // was there before the first order: a venue added later is spent from, but raises no limit. Nor
    // does cash no order may be sent to.
    const capital = [...this.#s.baselines]
      .filter(([id, b]) => b.isCapital && this.#allow.has(id))
      .reduce((a, [, b]) => a + b.cashMicro, 0n);
    let caps: ReturnType<typeof capsOf>;
    try {
      caps = capsOf(policyLimitsAt(this.#policy, now), capital);
    } catch {
      return "limit:policy_unusable";
    }
    const buys = ids.flatMap((id) => (this.#s.fills.get(id) ?? []).filter((f) => f.side === "buy"));
    const paid = (fs: readonly VenueFill[]): Micro =>
      fs.reduce((a, f) => a + notionalMicro(f.priceMicro, f.qty) + f.feeMicro, 0n);
    const worst = (x: OrderIntent, qty: bigint): Micro => {
      const venue = this.#venues.get(x.venueId);
      if (!venue) throw new Error(`venue ${x.venueId} is not known`);
      return worstBuyMicro(venue.feeParams, qty, x.limitPriceMicro);
    };
    const coming = (os: readonly LocalOrder[]): Micro =>
      os
        .filter((o) => o.intent.side === "buy")
        .reduce((a, o) => a + worst(o.intent, unrecordedBuy(o)), 0n);
    /**
     * The most the contracts held can have cost: what was paid for them, with
     * a starting position (no recorded cost) at a dollar each, and never more
     * than a dollar each plus the fees, so a position sold stops counting.
     */
    const costHeld = (contractId: string): Micro => {
      const mine = buys.filter((f) => f.contractId === contractId);
      let start = 0n;
      let held = 0n;
      for (const id of ids) {
        const base = this.#s.baselines.get(id)?.positions;
        if (base && Object.hasOwn(base, contractId)) start += base[contractId] ?? 0n;
        held += this.#holdings(id).held.get(contractId) ?? 0n;
      }
      if (held <= 0n) return 0n;
      return minBig(
        start * PRICE_SCALE + paid(mine),
        held * PRICE_SCALE + mine.reduce((a, f) => a + f.feeMicro, 0n),
      );
    };
    let comingSame: Micro;
    let next: Micro;
    try {
      const order = worst(i, i.qty);
      comingSame = coming(others.filter((o) => o.intent.contractId === i.contractId)) + order;
      next = coming(others) + order;
    } catch {
      // The venue's fee rules give no fee, so the most the order can cost is not known.
      return "limit:fees_unusable";
    }
    if (costHeld(i.contractId) + comingSame > caps.position) return "limit:policy_position";
    const dayStart = Math.floor(now / DAY) * DAY;
    if (paid(buys.filter((f) => f.countsAt >= dayStart)) + next > caps.day)
      return "limit:policy_day";
    if (paid(buys.filter((f) => f.countsAt >= now - 7 * DAY)) + next > caps.week)
      return "limit:policy_week";
    const contracts = new Set(ids.flatMap((id) => [...this.#holdings(id).held.keys()]));
    const total = [...contracts].reduce((a, c) => a + costHeld(c), 0n);
    return total + next > caps.total ? "limit:policy_total" : null;
  }

  async #submit(i: OrderIntent): Promise<SubmitOutcome> {
    const existing = this.#s.orders.get(i.key);
    if (existing) {
      if (!sameIntent(existing.intent, i))
        return this.#block(i.key, "key_reused_for_a_different_order");
      // A repeat is a new request to trade: this call's eligibility flag must itself be exactly true.
      const why = ineligible(i);
      if (why !== null) return this.#block(i.key, why, existing);
      const resumable =
        existing.status === "unknown" ||
        ((existing.status === "pending" || existing.status === "not_placed") &&
          existing.abandoned === null);
      const refused = resumable ? await this.#drive(existing) : null;
      return this.#outcome(existing, refused);
    }
    const why = this.#refusal(i, null);
    if (why !== null) return this.#block(i.key, why);
    this.#record({ type: "intent", key: i.key, intent: i, at: this.#now() });
    const o = this.#s.orders.get(i.key);
    if (!o) throw new Error("intent not recorded");
    const refused = await this.#drive(o);
    return this.#outcome(o, refused);
  }

  #block(key: string, reason: string, o?: LocalOrder): SubmitOutcome {
    this.#record({ type: "blocked", key, reason, at: this.#now() });
    return o ? { accepted: false, key, reason, order: view(o) } : { accepted: false, key, reason };
  }

  #outcome(o: LocalOrder, refused: string | null): SubmitOutcome {
    if (refused !== null) return { accepted: false, key: o.key, reason: refused, order: view(o) };
    // An order that will never be sent is not reported as accepted.
    if (o.abandoned !== null && !isVenueStatus(o.status))
      return { accepted: false, key: o.key, reason: `abandoned:${o.abandoned}`, order: view(o) };
    return { accepted: true, order: view(o) };
  }

  #abandon(o: LocalOrder, reason: string): void {
    if (o.abandoned === null)
      this.#record({ type: "abandoned", key: o.key, reason, at: this.#now() });
  }

  /**
   * Send, retry and resolve one order until its fate is known or nothing more can safely be done.
   * @returns the reason a send was refused on this call (logged as blocked), or null
   */
  async #drive(o: LocalOrder): Promise<string | null> {
    const venue = this.#venues.get(o.intent.venueId);
    if (!venue) return "venue_unknown";
    let sends = 0;
    let refused: string | null = null;
    while (sends < this.#maxAttempts) {
      if (o.status === "unknown") {
        // Never send again while an earlier attempt may have placed the order.
        const r = await this.#resolve(o, venue);
        if (r !== "absent") break;
      }
      if (o.status !== "pending" && o.status !== "not_placed") break;
      if (o.abandoned !== null) break;
      if (o.cancelRequested) {
        this.#abandon(o, "cancel_requested");
        break;
      }
      // "Absent" after a timeout is not "will never exist": the request may still land. Only a venue
      // that refuses a second order under the same client id makes sending the key again safe.
      const unique: unknown = venue.uniqueClientOrderIds;
      if ((o.inDoubt || o.attemptOpen) && unique !== true) {
        this.#abandon(o, "unknown_fate_without_unique_client_ids");
        break;
      }
      // Every check, again, immediately before this send (a first one or a resumed one).
      const why = this.#refusal(o.intent, o.key);
      if (why === "emergency_stop" || why === "expired") {
        this.#abandon(o, why);
        break;
      }
      if (why !== null) {
        this.#record({ type: "blocked", key: o.key, reason: why, at: this.#now() });
        refused = why;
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
      if (res.ok) this.#adopt(o, res.value.order, false, true);
      else if (res.error === "outage")
        this.#record({ type: "not_sent", key: o.key, at: this.#now() });
      else this.#record({ type: "timed_out", key: o.key, at: this.#now() });
    }
    if (o.status === "unknown") await this.#resolve(o, venue);
    // A stop or a cancel that arrived while the order was in flight still closes it.
    if ((this.#s.stopped || o.cancelRequested) && o.status === "open") await this.#cancel(o);
    await this.#pullFills(o.intent.venueId);
    return refused;
  }

  /** The venue order that is this local order: the one already adopted, else one that matches the intent. */
  #own(o: LocalOrder, found: readonly VenueOrder[]): VenueOrder | undefined {
    return o.venueOrderId === null
      ? found.find((x) => isOrderOf(o.intent, x))
      : found.find((x) => x.venueOrderId === o.venueOrderId);
  }

  /** Ask the venue what it holds under the key and take its answer. */
  async #resolve(
    o: LocalOrder,
    venue: VenueExecutionAdapter,
  ): Promise<"found" | "absent" | "mismatch" | "unresolved"> {
    const res = await venue.findOrders(o.key);
    if (!res.ok) return "unresolved";
    const own = this.#own(o, res.value);
    if (own) return this.#adopt(o, own, true) ? "found" : "mismatch";
    if (res.value.length > 0) {
      if (o.venueOrderId === null) this.#mismatch(o, false);
      return "mismatch";
    }
    if (!isVenueStatus(o.status) && o.status !== "not_placed")
      this.#record({ type: "absent", key: o.key, at: this.#now() });
    return "absent";
  }

  /**
   * The venue holds an order under the key that is not the order asked for.
   * It is not adopted; the local order is recorded as not placed and is
   * never sent again. Reconciliation reports the venue's order.
   */
  #mismatch(o: LocalOrder, fromSubmit: boolean): void {
    if (!isVenueStatus(o.status)) {
      // The submit answer returned another order, so this attempt placed nothing.
      if (fromSubmit) this.#record({ type: "not_sent", key: o.key, at: this.#now() });
      else if (o.status !== "not_placed")
        this.#record({ type: "absent", key: o.key, at: this.#now() });
    }
    if (o.abandoned !== MISMATCH)
      this.#record({ type: "abandoned", key: o.key, reason: MISMATCH, at: this.#now() });
  }

  /**
   * Take the venue's description of an order as the local order's state.
   * @param confirmed true for a look-up's answer; false for a submit or cancel answer
   * @returns false when the venue order is not this order (nothing is taken from it)
   */
  #adopt(o: LocalOrder, vo: VenueOrder, confirmed: boolean, fromSubmit = false): boolean {
    if (!isOrderOf(o.intent, vo)) {
      if (o.venueOrderId === null) this.#mismatch(o, fromSubmit);
      return false;
    }
    // A second venue order under the key is a duplicate, not this order; reconciliation reports it.
    if (o.venueOrderId !== null && o.venueOrderId !== vo.venueOrderId) return false;
    if (o.venueOrderId === null)
      this.#record({ type: "acked", key: o.key, venueOrderId: vo.venueOrderId, at: this.#now() });
    if (confirmed) {
      // A finished order read back from the venue does not reopen.
      if (o.confirmed && isTerminal(o.status) && !isTerminal(vo.status)) return true;
    } else if (isTerminal(o.status) || o.confirmed || vo.filledQty < o.venueFilledQty) {
      // A submit or cancel answer can arrive late: it never replaces a finished or read-back state.
      return true;
    }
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
    return true;
  }

  async #cancel(o: LocalOrder): Promise<void> {
    const venue = this.#venues.get(o.intent.venueId);
    if (!venue) return;
    if (isTerminal(o.status)) return;
    // Logged before any venue call: a cancel is owed from now on, whatever the venue answers.
    if (!o.cancelRequested) this.#record({ type: "cancel_requested", key: o.key, at: this.#now() });
    if (o.status === "unknown") await this.#resolve(o, venue);
    if (o.status === "pending" || o.status === "not_placed") {
      // Not at the venue: it must never be sent. (If a timed-out request lands later, reconcile cancels it.)
      this.#abandon(o, "cancel_requested");
      return;
    }
    if (o.status !== "open") return;
    const res = await venue.withdrawOrder(o.key);
    if (!res.ok) return;
    // The cancel answer is not final (a fill made just before does not show in it): read the order back.
    const back = await this.#resolve(o, venue);
    if (back !== "found" && res.value.order) this.#adopt(o, res.value.order, false);
  }

  /** Take new records from the venue's feed, one pull per venue at a time; each fill id is applied once. */
  #pullFills(venueId: string): Promise<Pull> {
    const before = this.#pulls.get(venueId) ?? Promise.resolve();
    const next = before.then(() => this.#pullOnce(venueId));
    this.#pulls.set(
      venueId,
      next.catch(() => undefined),
    );
    return next;
  }

  async #pullOnce(venueId: string): Promise<Pull> {
    const venue = this.#venues.get(venueId);
    const cursor = this.#s.cursors.get(venueId);
    if (!venue || cursor === undefined) return { ok: false, fresh: 0, repeats: 0, unreadable: [] };
    const res = await venue.listEvents(cursor);
    if (!res.ok) return { ok: false, fresh: 0, repeats: 0, unreadable: [] };
    const read = readFeed(
      res.value,
      cursor,
      this.#readTo.get(venueId) ?? cursor,
      this.#s.fillIds.get(venueId) ?? new Set(),
    );
    for (const f of read.fills) {
      // A fill belongs to a local order only if it is that order's: same venue, side and contract,
      // and the venue order already adopted (if any). Anything else is recorded unmatched and reported.
      const local = this.#s.orders.get(f.clientOrderId);
      const matched =
        local !== undefined &&
        local.intent.venueId === venueId &&
        local.intent.side === f.side &&
        local.intent.contractId === f.contractId &&
        local.abandoned !== MISMATCH &&
        (local.venueOrderId === null || local.venueOrderId === f.venueOrderId);
      this.#record({
        type: "fill",
        venueId,
        key: matched ? f.clientOrderId : null,
        fill: f,
        at: this.#now(),
      });
    }
    this.#readTo.set(venueId, read.readTo);
    if (read.cursor > cursor)
      this.#record({ type: "cursor", venueId, seq: read.cursor, at: this.#now() });
    return {
      ok: true,
      fresh: read.fills.length,
      repeats: read.repeats,
      unreadable: read.unreadable,
    };
  }

  async #reconcileVenue(venueId: string): Promise<ReconcileReport> {
    const venue = this.#venues.get(venueId);
    const discrepancies: Discrepancy[] = [];
    const corrected: string[] = [];
    let complete = true;
    const noted = new Set<string>();
    const note = (code: Discrepancy["code"], key: string | null, detail: string): void => {
      const id = `${code}|${key ?? ""}`;
      if (key !== null && code !== "venue_unreachable" && noted.has(id)) return;
      noted.add(id);
      discrepancies.push({ code, key, detail });
    };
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
    const unread = new Set<string>();
    for (const o of mine) {
      // With the stop on, an order that was never placed never will be.
      if (this.#s.stopped && (o.status === "pending" || o.status === "not_placed"))
        this.#abandon(o, "emergency_stop");
      // Everything that was ever sent is read back until it is finished and confirmed: an order
      // the venue did not hold when asked can still have landed since.
      if (o.attempts === 0 || (isTerminal(o.status) && o.confirmed)) continue;
      const res = await venue.findOrders(o.key);
      if (!res.ok) {
        complete = false;
        unread.add(o.key);
        note("venue_unreachable", o.key, res.detail);
        continue;
      }
      const live = res.value.filter((x) => x.status !== "rejected");
      if (live.length > 1)
        note("duplicate_venue_order", o.key, `${String(live.length)} venue orders under one key`);
      const foreign = res.value.filter((x) => !isOrderOf(o.intent, x));
      if (foreign.length > 0)
        note(
          "venue_order_mismatch",
          o.key,
          `${String(foreign.length)} venue order(s) under the key differ from the intent; not adopted`,
        );
      const before = o.status;
      const own = this.#own(o, res.value);
      if (own) this.#adopt(o, own, true);
      else if (res.value.length > 0) {
        if (o.venueOrderId === null) this.#mismatch(o, false);
      } else if (!isVenueStatus(o.status) && o.status !== "not_placed")
        this.#record({ type: "absent", key: o.key, at: this.#now() });
      if (o.status !== before) corrected.push(o.key);
      if (o.status === "open" && (o.cancelRequested || this.#s.stopped)) {
        await this.#cancel(o);
        if (!(isTerminal(o.status) && o.confirmed)) complete = false;
      }
    }
    // Reported on every pass for as long as it lasts: such an order holds its share of the limits.
    for (const o of mine)
      if (mayStillLand(o))
        note(
          "may_still_land",
          o.key,
          "the send timed out and the venue did not hold the order when asked; it may still land, and it counts against the limits until it is found",
        );
    const open = await venue.listOpenOrders();
    if (!open.ok) {
      complete = false;
      note("venue_unreachable", null, open.detail);
    } else
      for (const vo of open.value) {
        const local = this.#s.orders.get(vo.clientOrderId);
        const held = local?.intent.venueId === venueId ? local : undefined;
        // Accounted for only when held here as this very order and open; a finished local order
        // under the same key does not explain an order that is open at the venue.
        if (held?.status === "open" && held.venueOrderId === vo.venueOrderId) continue;
        if (held && unread.has(held.key)) continue;
        if (!held)
          note(
            "orphan_venue_order",
            vo.clientOrderId,
            `venue order ${vo.venueOrderId} has no local intent`,
          );
        else if (!isOrderOf(held.intent, vo))
          note(
            "venue_order_mismatch",
            held.key,
            `venue order ${vo.venueOrderId} is open under the key and differs from the intent`,
          );
        else
          note(
            "duplicate_venue_order",
            held.key,
            `venue order ${vo.venueOrderId} is open; the local order is ${held.status} (${held.venueOrderId ?? "no venue order"})`,
          );
        if (this.#s.stopped || held?.cancelRequested === true) {
          const res = await venue.withdrawOrder(vo.clientOrderId);
          if (!res.ok) complete = false;
        }
      }
    const pulled = await this.#pullFills(venueId);
    if (!pulled.ok) {
      complete = false;
      note("venue_unreachable", null, "the record feed could not be read");
    }
    for (const u of pulled.unreadable)
      discrepancies.push({
        code: "unreadable_record",
        key: u.key,
        detail: `a feed record was not taken and is read again on every pass; what its order may have filled still counts in full: ${u.detail}`,
      });
    for (const f of this.#s.fills.get(venueId) ?? []) {
      const local = this.#s.orders.get(f.clientOrderId);
      if (local?.intent.venueId !== venueId || !local.fills.some((x) => x.fillId === f.fillId)) {
        discrepancies.push({
          code: "orphan_fill",
          key: f.clientOrderId,
          detail: `fill ${f.fillId} matches no local order`,
        });
        continue;
      }
      const lim = local.intent.limitPriceMicro;
      if (f.side === "buy" ? f.priceMicro > lim : f.priceMicro < lim)
        discrepancies.push({
          code: "limit_breach",
          key: local.key,
          detail: `fill ${f.fillId} at ${String(f.priceMicro)} beyond the limit`,
        });
    }
    for (const o of mine) {
      if (o.filledQty > o.intent.qty)
        note("overfill", o.key, `${String(o.filledQty)} filled of ${String(o.intent.qty)}`);
      if (pulled.ok && o.confirmed && isTerminal(o.status) && o.filledQty !== o.venueFilledQty)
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
