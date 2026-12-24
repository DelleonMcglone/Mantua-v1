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
 *    its share of the limits: nothing can prove it will not land.
 *    Reconciliation reports each one as `may_still_land` on every pass and
 *    the stop report lists it. Only an operator's write-off (`writeOff`)
 *    gives that share back, once the venue has been asked and two landing
 *    windows have passed by every clock there is to ask. If the order lands
 *    after all it is recorded and counted again, beyond a limit if need be,
 *    and reported.
 *  - **Written before it is acted on.** Every event is durable in the log
 *    before the executor does what it says. Events are written one at a time
 *    and each is decided from a state that holds all the ones before it. When
 *    the outcome of a write is not known, nothing else is written or sent
 *    until the log has said whether it holds it.
 *  - **One writer at a time.** Any number of executors, in any number of
 *    processes, can be opened on one log. An event is written only if the log
 *    holds exactly the events this executor has seen. When another one wrote
 *    first, the write is refused (`LogConflict`), nothing is sent, and this
 *    executor is `lost`: a new one must be opened. So no two of them spend the
 *    same room under a limit, and no two send the same attempt. A send that is
 *    already on its way when another executor writes is an attempt without an
 *    outcome to that one: it asks the venue, and if it sends the key again
 *    the first request stays in doubt until an order is found.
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
 *    the executor does not hold as open is cancelled too, at the venues and
 *    in the log at the same time, so neither waits for the other. The stop
 *    does not compete for its place in the log: it takes the next one, so
 *    another executor that keeps writing cannot keep it out. Once logged the
 *    stop survives a restart and no executor of the log can log a new attempt;
 *    until then the others may still trade. A request that is already under
 *    way, in this process or another, can still go out and land; it is listed
 *    in the report, and the next stop or reconcile cancels it (this executor
 *    withdraws its own as soon as the venue answers). If the log cannot be
 *    written this executor is stopped all the same, reports
 *    `log:stop_not_recorded`, and tries again on every stop call and before
 *    any other event. The other executors, and one started from the log before
 *    that succeeds, do not know of the stop: the operator must stop their
 *    processes. There is no resume in this module, and `state()` is a
 *    copy: nothing handed out can clear the stop.
 *
 * SIMULATION ONLY: the executor refuses any venue that was not created by
 * `createSimulatedVenue`.
 */

import {
  apply,
  cloneState,
  copyEvent,
  emptyState,
  fold,
  isSettled,
  isLogTime,
  isTerminal,
  isVenueStatus,
  landedAfterWriteOff,
  LogConflict,
  LogFailure,
  maybeLive,
  mayStillLand,
  snapshotIntent,
  writeOffWords,
  type ExecEvent,
  type ExecLogStore,
  type ExecState,
  type LocalOrder,
  type LocalStatus,
  type OrderIntent,
  type RecordedFill,
  type StopEvent,
  type WriteOff,
} from "./order-log.ts";
import { readFeed, type UnreadableRecord } from "./feed.ts";
import { capsOf, committedPolicy, policyLimitsAt } from "./policy-limits.ts";
import { isSimulatedVenue } from "./sim-venue.ts";
import type { Clock, Micro, VenueExecutionAdapter, VenueOrder } from "./types.ts";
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
  /**
   * Simulation setting. The longest a request sent to a venue can take to land
   * there, in milliseconds: a whole number, one or more. Each attempt is
   * logged with the window it was made with, so executors of one log can have
   * different ones: a write-off waits for the longest. After the log has an
   * attempt, its request leaves within one window (or not at all) and lands
   * within another, so an order the venue does not hold two windows after its
   * last attempt is taken as one that will not land. The venue does not promise it: if one lands
   * later all the same, it is recorded, counted and reported.
   */
  readonly landingWindowMs: number;
}

/** What an operator asks for when writing an order off. */
export interface WriteOffRequest {
  readonly key: string;
  /** One line, at most 500 characters. */
  readonly reason: string;
  /** Who asks: one line, at most 100 characters. The caller must have authenticated them. */
  readonly operator: string;
  /**
   * Only for a finished buy whose fill records cannot be read: the contracts
   * the venue says it filled and no record shows, which the operator accepts
   * as bought at the worst case. It must be exactly that number, which a
   * refusal states (`unread_fills:<contracts>`).
   */
  readonly acceptUnreadQty?: bigint;
}

/**
 * `done: true`: the order is written off; `repeated` when it already was, and
 * this call wrote and changed nothing. `done: false`: nothing was written off.
 */
export type WriteOffOutcome =
  | { readonly done: true; readonly repeated: boolean; readonly order: OrderView }
  | {
      readonly done: false;
      readonly key: string;
      readonly reason: string;
      readonly order?: OrderView;
    };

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
  readonly writtenOff: WriteOff | null;
  /** Unread fills an operator accepted as bought at the worst case, not yet replaced by a record. */
  readonly acceptedUnreadQty: bigint;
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
    | "landed_after_write_off"
    | "venue_fill_reduced"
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
  writtenOff: o.writtenOff,
  acceptedUnreadQty: acceptedQty(o),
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
 * finished only by a cancel answer: all of its unfilled quantity. What an
 * operator accepted as bought is not here: it counts as a buy (`#accepted`).
 */
const unrecordedBuy = (o: LocalOrder): bigint => {
  if (isSettled(o)) return pos(o.venueFilledQty - o.filledQty) - acceptedQty(o);
  if (isTerminal(o.status) || maybeLive(o)) return pos(o.intent.qty - o.filledQty);
  return 0n;
};

/** The contracts an operator accepted as bought that no fill record has replaced since. */
function acceptedQty(o: LocalOrder): bigint {
  if (o.accepted === null || !isSettled(o)) return 0n;
  return pos(minBig(o.accepted.upTo, o.venueFilledQty) - o.filledQty);
}

const DAY = 86_400_000;
/** The longest landing window accepted. */
const MAX_WINDOW = 7 * DAY;
/** How often a stop starts again from the log because another executor wrote to it meanwhile. */
const STOP_RESTARTS = 5;
/** How long a stop goes on writing to the log, by the clock. The venues are done before that. */
const STOP_WAIT_MS = 10_000;

const atVenueOrUnknown = (o: LocalOrder): boolean => o.status === "unknown" || o.status === "open";

/** Text for any value. A value that cannot be turned into text must not stop what is being recorded. */
const textOf = (x: unknown): string => {
  try {
    return String(x);
  } catch {
    return "(not text)";
  }
};
/** An error of the order log, not of a venue. */
const isLogFault = (e: unknown): boolean => e instanceof LogConflict || e instanceof LogFailure;
const message = (e: unknown): string => (e instanceof Error ? e.message : textOf(e));

function checkedSettings(d: ExecutorDeps): {
  limits: ExecLimits;
  maxAttempts: number;
  landingWindowMs: number;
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
  const landingWindowMs: unknown = d.landingWindowMs;
  if (
    typeof landingWindowMs !== "number" ||
    !Number.isInteger(landingWindowMs) ||
    landingWindowMs < 1 ||
    landingWindowMs > MAX_WINDOW
  )
    return bad("landingWindowMs must be a whole number of milliseconds, from 1 to seven days");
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
    landingWindowMs,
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

/** A write whose outcome is not known yet. */
interface Unsure {
  readonly e: ExecEvent;
  readonly after: number;
  readonly ticket: object;
}

/** A stop in force that the log is not known to hold. */
interface Owed {
  readonly e: StopEvent;
  /** The write of it whose outcome is not known, or null when none is open. */
  ticket: object | null;
}

export class Executor {
  readonly #d: Pick<ExecutorDeps, "clock" | "log">;
  readonly #limits: ExecLimits;
  readonly #maxAttempts: number;
  readonly #window: number;
  readonly #venues = new Map<string, VenueExecutionAdapter>();
  readonly #allow: ReadonlySet<string>;
  /** The risk policy as committed, read here: a caller cannot give another one. */
  readonly #policy = committedPolicy();
  readonly #inflight = new Map<string, { intent: OrderIntent; promise: Promise<SubmitOutcome> }>();
  readonly #pulls = new Map<string, Promise<unknown>>();
  /** The last feed record looked at, by venue: ahead of the logged position while a record cannot be read. */
  readonly #readTo = new Map<string, number>();
  #s = emptyState();
  /** How many events of the log are in the state. */
  #seen = 0;
  /** The writes, one after another: each is decided from a state that holds all the ones before it. */
  #queue: Promise<unknown> = Promise.resolve();
  #unsure: Unsure | null = null;
  /** Set when another executor wrote to the log: this one's state is out of date for good. */
  #lost: LogConflict | null = null;
  /** Set from the moment of the stop until the log has said that it holds one. */
  #unlogged: Owed | null = null;
  /** Keys a cancel was asked for: they count from the call on, before the log holds the request. */
  readonly #cancelAsked = new Set<string>();
  /** Where in the log each order's last attempt is. */
  readonly #attemptPlace = new Map<string, number>();
  /** This executor's own time when it read the log; the first it gave since, if it gave none then. */
  #openedAt: number | null = null;

  private constructor(d: ExecutorDeps) {
    const settings = checkedSettings(d);
    // Not the caller's object: replacing its clock or log afterwards changes nothing.
    this.#d = Object.freeze({ clock: d.clock, log: d.log });
    this.#limits = settings.limits;
    this.#maxAttempts = settings.maxAttempts;
    this.#window = settings.landingWindowMs;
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
  }

  /**
   * An executor whose state is the log's. Everything given is read before the
   * log is: changing the object afterwards changes nothing.
   * @param d the clock, the log, the simulated venues, the allowlist and the limits
   * @throws when a venue is not a simulator made by `createSimulatedVenue`, a setting is not a usable
   *   number, the log cannot be read whole, or a venue the log knows is not among those given
   */
  static async open(d: ExecutorDeps): Promise<Executor> {
    const e = new Executor(d);
    await e.#load();
    // Without the venue, what was spent and is held there could not be read back or priced.
    const missing = e.#missing();
    if (missing.length > 0)
      throw new Error(
        `the log holds venue ${missing.join(", ")}, which was not given; nothing can be sent`,
      );
    return e;
  }

  async #load(): Promise<void> {
    const events = await this.#d.log.readAll();
    this.#s = fold(events);
    this.#seen = events.length;
    this.#openedAt = this.#clock();
    for (const [i, e] of events.entries()) {
      if (e.at > this.#lastAt) this.#lastAt = e.at;
      if (e.type === "attempt") this.#attemptPlace.set(e.key, i + 1);
    }
  }

  /** The venues the log holds that this executor was not given. */
  #missing(): string[] {
    return this.#logged().filter((id) => !this.#venues.has(id));
  }

  // ── reads ──────────────────────────────────────────────────────────────

  get stopped(): boolean {
    return this.#s.stopped !== null;
  }

  /**
   * True once another executor has written to the log: every call that would
   * write then throws `LogConflict`, and a new executor must be opened. An
   * emergency stop still works.
   */
  get lost(): boolean {
    return this.#lost !== null;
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
   * A copy of the state held in memory. It equals `fold(log)` except while a
   * stop could not be logged, while the outcome of a write is not known (it is
   * settled before the next one), and once another executor has written to the
   * log (`lost`). A stop called on a lost executor reads the log again, and
   * this then shows what the stop ended with. Changing the copy changes nothing in the executor: in
   * particular it cannot clear the stop.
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
      await this.#write(() =>
        this.#s.baselines.has(id)
          ? null
          : {
              type: "baseline",
              venueId: id,
              cashMicro: bal.value.cashMicro,
              positions: Object.freeze({ ...bal.value.positions }),
              cursor: ev.value.reduce((a, e) => Math.max(a, e.seq), 0),
              at: this.#now(),
            },
      );
    }
    return failed;
  }

  /**
   * Place an order once. Calling again with the same key never places a
   * second order: it resumes or reports the first, and a resumed send passes
   * every check again with this call's eligibility flag.
   * @param intent the order and its idempotency key (copied; later changes to the object have no effect)
   * @throws when the log cannot be written: nothing is sent that the log does not hold. A
   *   `LogConflict` means another executor wrote to it, and a new one must be opened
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
        return this.#block(typeof key === "string" ? key : "", "invalid_order");
      }
      const running = this.#inflight.get(i.key);
      if (running) {
        // The call in flight answers this one only if it is the same order from an eligible caller.
        if (!sameIntent(running.intent, i))
          return this.#block(i.key, "key_reused_for_a_different_order");
        const why = ineligible(i);
        if (why !== null) return this.#block(i.key, why);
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
   * It counts from this call on: an order whose attempt is still being
   * written is not sent. If the log then fails, the call throws, and this
   * executor still never sends the order.
   * @returns the order after the request, or null when the log holds none under the key
   * @throws LogConflict when another executor has written to the log: the order may be there
   */
  async cancel(key: string): Promise<OrderView | null> {
    if (this.#s.orders.has(key) || this.#inflight.has(key)) this.#cancelAsked.add(key);
    await this.#upToDate();
    const o = this.#s.orders.get(key);
    if (o) await this.#cancel(o);
    // The log holds the request now, or there is nothing left to cancel. Had it failed, the mark stays.
    this.#cancelAsked.delete(key);
    if (!o) return null;
    await this.#pullFills(o.intent.venueId);
    return view(o);
  }

  /**
   * Bring local state to the venue's: read back every order that is not
   * finished and confirmed, re-send cancels that are still owed, flag (and,
   * when stopped, cancel) every open venue order the executor does not hold
   * as open, take new fills from the feed, and check cash and positions
   * against baseline + recorded fills.
   * @throws LogConflict when another executor has written to the log, LogFailure when the log fails:
   *   neither is a venue's fault, and nothing found could be recorded
   */
  async reconcile(): Promise<ReconcileReport[]> {
    await this.#upToDate();
    const out: ReconcileReport[] = [];
    for (const id of this.#venues.keys()) {
      try {
        out.push(await this.#reconcileVenue(id));
      } catch (e) {
        if (isLogFault(e)) throw e;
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
   * Give up an order that holds limits and that nothing else can finish
   * (EX-L). SIMULATION ONLY. It never sends anything and never restarts
   * buying after a stop. Two cases, told apart by what the venue answers now:
   *
   *  - The venue does not hold the order. Its limits are released if the
   *    venue is asked on this call and says so, and two landing windows have
   *    passed since its last attempt was logged: the longest window any of
   *    its attempts was made with, or this executor's if that is longer. They
   *    must have passed by this executor's clock, and also by the log's own
   *    clock, which all its writers share. If the log keeps none, a time
   *    another executor wrote proves nothing, so an attempt that was in the
   *    log when this executor opened it counts from then. A logged time that is
   *    ahead of this executor's clock is wrong: with a clock of the log's own
   *    to prove the wait, this clock counts from when the log was opened;
   *    without one, the write-off has to wait for that time. The
   *    wait can still end early if the log's clock jumps forward, and with it
   *    this executor's does too, or was ahead only while it logged the attempt
   *    (the wait then counts from when it opened the log, perhaps long ago). The order is never sent
   *    again. If it lands after all, reconciling records
   *    it, counts it against the limits again whatever they are, cancels what
   *    is open of it, and reports `landed_after_write_off` on every pass.
   *  - The venue holds the order, finished, and says it filled more than the
   *    feed's records show (a record that can never be read). The contracts
   *    were bought, so nothing is released: the operator accepts that number
   *    (`acceptUnreadQty`) as a buy at the worst price and fee, on the day of
   *    the write-off, or of its last attempt if that is later. It then ages
   *    out of the day's and the week's limit like any other buy, instead of
   *    counting as bought today for good. If the record is read later, it
   *    replaces what was accepted. A venue that once said too much was filled
   *    keeps that number counted until the operator accepts it here.
   *
   * Refused, with nothing written, in every other case: the order is open at
   * the venue, the venue or its feed cannot be asked, it is still being sent,
   * a window has not passed, or it holds nothing. An order that landed after
   * it was written off is refused as `landed_after_write_off`.
   *
   * The operator is an argument and is trusted: nothing here checks who asks.
   * Whatever calls this must have authenticated them. A route must use `requireOpsAuth` and pass the operator it gives.
   * @param given the order, the reason, the operator and what they accept (each read once)
   */
  async writeOff(given: WriteOffRequest): Promise<WriteOffOutcome> {
    const no = (key: string, reason: string, o?: LocalOrder): WriteOffOutcome =>
      o ? { done: false, key, reason, order: view(o) } : { done: false, key, reason };
    const asked = given as Partial<Record<keyof WriteOffRequest, unknown>> | null;
    const { key, reason, operator, acceptUnreadQty = 0n } = asked ?? {};
    if (typeof key !== "string" || key === "") return no("", "invalid_key");
    const words = writeOffWords(reason, operator);
    if (words === null) return no(key, "invalid_reason_or_operator");
    if (typeof acceptUnreadQty !== "bigint" || acceptUnreadQty < 0n)
      return no(key, "invalid_quantity");
    await this.#upToDate();
    const o = this.#s.orders.get(key);
    if (!o) return no(key, "unknown_order");
    const venue = this.#venues.get(o.intent.venueId);
    if (!venue) return no(key, "venue_unknown", o);
    // Nothing was ever sent, so nothing can land: there is only the recording to end.
    if (o.attempts === 0) return no(key, maybeLive(o) ? "not_sent_use_cancel" : "nothing_held", o);
    // Taken before the venue is asked: its answer is at least this recent.
    const since = this.#clock();
    if (since === null) return no(key, "clock_invalid", o);
    const opened = (this.#openedAt ??= since);
    const place = this.#attemptPlace.get(key) ?? 0;
    const age = await this.#age(place);
    const found = await venue.findOrders(key);
    if (!found.ok) return no(key, "venue_cannot_say", o);
    const own = this.#own(o, found.value);
    await this.#take(o, found.value);
    if (found.value.some((x) => x.status === "open"))
      return no(key, o.writtenOff ? "landed_after_write_off" : "open_at_venue", o);
    if (!(await this.#pullFills(o.intent.venueId)).ok) return no(key, "venue_cannot_say", o);
    const refusal: { why?: string } = {};
    // Decided when it is this event's turn to be written, from the state at that moment.
    const e = await this.#write(() => {
      const refuse = (why: string): null => {
        refusal.why = why;
        return null;
      };
      const write = (unreadQty: bigint): ExecEvent =>
        ({ type: "written_off", key, ...words, unreadQty, at: this.#now() }) as const;
      if (this.#inflight.has(key)) return refuse("in_flight");
      if (mayStillLand(o)) {
        // A fill of an order the venue says it does not hold: it contradicts itself.
        if (o.filledQty > 0n) return refuse("venue_cannot_say");
        if (o.writtenOff !== null) return null;
        if (acceptUnreadQty !== 0n) return refuse("unread_fills:0");
        const wait = 2 * Math.max(this.#window, o.windowMs);
        // A time ahead of this clock came from a clock that was wrong. The log's own then proves the
        // wait, and this one counts from when it first read the log.
        const from =
          age === null
            ? Math.max(o.attemptedAt, opened)
            : o.attemptedAt > since
              ? opened
              : o.attemptedAt;
        return this.#attemptPlace.get(key) === place &&
          since - from > wait &&
          (age === null || age > wait)
          ? write(0n)
          : refuse("landing_window");
      }
      if (own && isSettled(o)) {
        const unread = o.intent.side === "buy" ? unrecordedBuy(o) : 0n;
        if (unread === 0n) {
          if (o.accepted !== null) return null;
          return refuse(o.writtenOff ? "landed_after_write_off" : "nothing_held");
        }
        return acceptUnreadQty === unread
          ? write(unread)
          : refuse(`unread_fills:${String(unread)}`);
      }
      // The venue showed the order before and does not now.
      if (isVenueStatus(o.status)) return refuse("venue_cannot_say");
      return refuse("nothing_held");
    });
    if (refusal.why !== undefined) return no(key, refusal.why, o);
    return { done: true, repeated: e === null, order: view(o) };
  }

  /**
   * Halt: refuse new submissions from now on, abandon every order not yet
   * placed, cancel every working order, and cancel every order open at a
   * venue that is not held here as open. Safe to call again to retry cancels
   * that were not confirmed and a log write that failed. An error on one
   * order or venue is reported as unconfirmed and does not stop the rest.
   *
   * What is open at the venues is withdrawn and the stop is logged at the same
   * time. A slow or dead log does not delay the cancels, and a slow or dead
   * venue delays neither the stop in the log nor the cancels at the others.
   *
   * The stop goes into the log at whatever place is next, whatever other
   * executors write: one that keeps submitting cannot keep it out. It waits
   * for this executor's writes under way and its turn at the log, no more.
   * Until then other executors can go on trading; once the log holds the stop
   * none can log a new attempt. A request already on its way can still land:
   * it is in the report if its attempt was logged before the log was last
   * read. If the report says `log:stop_not_recorded`, the log is not known to
   * hold the stop, and the other executors do not know of it: call again, and
   * if that does not help, the operator must stop their processes.
   *
   * Then what was cancelled is read back and logged. These events do compete
   * with other executors' (a refusal, a fill): each time one of them was
   * first, the log is read again and the rest is done from there, at most
   * `STOP_RESTARTS` times. If the stop itself landed behind events this
   * executor had not seen, the log is read before anything is closed or
   * reported, also when it now holds a venue this executor was not given: that
   * one is reported as unconfirmed. If it cannot be read, or not again, the
   * report is of what this executor knew and says `log:not_recorded`.
   *
   * It ends when the log cannot say whether it took an event, or
   * `STOP_WAIT_MS` after the call (plus the calls under way then, and one
   * more reading of the log): nothing more is written on this
   * call, the venues are gone through once more, and every order whose end
   * could not be logged is reported as unconfirmed. Call again to finish. The
   * report needs an answer or an error from every venue and from the log: one
   * whose calls never end keeps this call from returning, with the rest done.
   */
  async emergencyStop(reason: string): Promise<StopReport> {
    // Stored as text, whatever was passed: the state holds no object a caller can change.
    const given: unknown = reason;
    return this.#stop(textOf(given), STOP_RESTARTS, this.#clock());
  }

  /**
   * One pass of a stop: put it in the log, then close what is open. An
   * executor that has not seen every event before the stop has the rest done
   * by a new one read from the log, and takes over the state that one ends with.
   * @param restarts how many times more the log may be read again
   * @param began when the stop was asked for, by the clock; null when it gave no time
   */
  async #stop(reason: string, restarts: number, began: number | null): Promise<StopReport> {
    if (!this.#s.stopped) {
      const e = Object.freeze({ type: "stop", reason, at: this.#now() } as const);
      // The stop takes effect in memory, at once, even if it cannot be written.
      apply(this.#s, e);
      this.#unlogged = { e, ticket: null };
    }
    // Every venue at once, and the log beside them: none of them waits for another, dead or slow.
    // What was withdrawn is read back and logged below, or by the next pass.
    const withdrawn = Promise.all(
      [...this.#venues.values()].map((v) => this.#withdrawOpen(v).catch(() => undefined)),
    );
    // It needs no more than its turn: not a state that is up to date, nor an earlier write settled.
    await this.#inTurn(async () => {
      await this.#logStop();
      if (!this.#lost) await this.#settle();
    }).catch(() => undefined);
    let report: StopReport | null = null;
    // Out of date when another executor has written: what is open is then read from the log, below.
    if (!this.#lost) {
      await withdrawn;
      report = await this.#close(began);
    }
    // Read again: another executor can have written while the orders were being closed.
    // Also when the stop's time is up: that pass writes nothing, so it is the last, and reports
    // what the log holds.
    if (this.lost && restarts > 0) {
      try {
        const fresh = new Executor(this.#deps());
        await fresh.#load();
        report = await fresh.#stop(this.#s.stopped?.reason ?? reason, restarts - 1, began);
        // Shown from here on. This executor stays lost, so nothing it still has under way can write.
        if (fresh.#seen >= this.#seen) {
          this.#s = fresh.#s;
          this.#seen = fresh.#seen;
        }
        return report;
      } catch {
        // The log cannot be read. What is open at the venues is still cancelled, below.
      }
    }
    await withdrawn;
    return report ?? this.#close(began);
  }

  /** Whether a stop has waited for the log as long as it may. Without a time, only a failure ends the wait. */
  #overdue(began: number | null): boolean {
    const now = this.#clock();
    return began !== null && now !== null && now - began > STOP_WAIT_MS;
  }

  /** What this executor was made with, for one that starts again from the log. */
  #deps(): ExecutorDeps {
    return {
      ...this.#d,
      venues: [...this.#venues.values()],
      venueAllowlist: [...this.#allow],
      limits: this.#limits,
      maxAttempts: this.#maxAttempts,
      landingWindowMs: this.#window,
    };
  }

  /** Close every order and report, with the stop in force. */
  async #close(began: number | null): Promise<StopReport> {
    const closed: string[] = [];
    const unconfirmed: string[] = [];
    const mayLand: string[] = [];
    const errored = new Set<string>();
    // Then nothing more is written on this call: another writer has the log, it does not say whether
    // it took the last event, or the stop has waited long enough.
    const dead = (): boolean =>
      this.#lost !== null ||
      this.#unsure !== null ||
      (this.#unlogged?.ticket ?? null) !== null ||
      this.#overdue(began);
    // Reported when the stop could not be written at first, also if it went in ahead of a later
    // event: the next call confirms it.
    if (this.#unlogged) unconfirmed.push("log:stop_not_recorded");
    for (const id of this.#missing()) unconfirmed.push(`venue:${id}`);
    for (const o of [...this.#s.orders.values()]) {
      if (dead()) {
        if (mayStillLand(o)) mayLand.push(o.key);
        else if (atVenueOrUnknown(o) || (!isTerminal(o.status) && o.abandoned === null))
          unconfirmed.push(o.key);
        continue;
      }
      try {
        await this.#abandonUnplaced(o, "emergency_stop");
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
            !errored.has(local.key) &&
            !dead()
          )
            continue;
          const res = await v.withdrawOrder(vo.clientOrderId);
          if (!res.ok) unconfirmed.push(`venue:${id}:${vo.clientOrderId}`);
        }
        if (!dead()) await this.#pullFills(id);
      } catch {
        unconfirmed.push(`venue:${id}`);
      }
    }
    if (dead() && !this.#unlogged) unconfirmed.push("log:not_recorded");
    return {
      reason: this.#s.stopped?.reason ?? "",
      closed,
      unconfirmed,
      mayStillLand: mayLand,
    };
  }

  /** Cancel everything open at a venue. */
  async #withdrawOpen(v: VenueExecutionAdapter): Promise<void> {
    const open = await v.listOpenOrders();
    if (open.ok) for (const vo of open.value) await v.withdrawOrder(vo.clientOrderId);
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
   * Decide and write one event. Writes are taken one at a time, in the order
   * they were asked for, and `decide` runs when its turn comes, on a state
   * that holds every event before it: nothing can change between what was
   * decided and what is written.
   * @param decide gives the event, or null when there is nothing (any more) to write
   * @returns the event, once the log holds it and the state shows it
   * @throws LogConflict when another executor wrote to the log; anything else when the log did not
   *   take the event or its outcome is not known. The state does not show the event then
   */
  #write<E extends ExecEvent>(decide: () => E | null): Promise<E | null> {
    return this.#turn(async () => {
      const given = decide();
      if (given === null) return null;
      await this.#append(given);
      return given;
    });
  }

  /** Run one step when the ones before it are done, with nothing unsettled and no stop owed that the log would take. */
  #turn<T>(step: () => Promise<T>): Promise<T> {
    return this.#inTurn(async () => {
      this.#throwIfLost();
      await this.#settle();
      await this.#logStop();
      this.#throwIfLost();
      return step();
    });
  }

  /** Run one step when the ones before it are done, whatever became of them. */
  #inTurn<T>(step: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(step);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  #throwIfLost(): void {
    if (this.#lost) throw this.#lost;
  }

  /**
   * Wait for the writes asked for so far, settle one of unknown outcome, and
   * ask the log whether it holds anything more: an order in it is then known
   * here, or this throws.
   * @throws when another executor has written to the log, or the log cannot say
   */
  #upToDate(): Promise<void> {
    return this.#turn(async () => {
      await this.#holds(this.#seen, {});
    });
  }

  /** The log's `wrote`, with another writer's event and a failure told apart from an answer. */
  async #holds(after: number, ticket: object): Promise<boolean> {
    try {
      return await this.#d.log.wrote(after, ticket);
    } catch (x) {
      if (!(x instanceof LogConflict)) throw new LogFailure(x);
      this.#lost = x;
      throw x;
    }
  }

  /** How long ago the event at a place was written, by the log's own clock; null when it keeps none. */
  async #age(place: number): Promise<number | null> {
    try {
      return (await this.#d.log.age?.(place)) ?? null;
    } catch (x) {
      throw new LogFailure(x);
    }
  }

  /**
   * Write a stop the log does not hold yet, at whatever place is next. A
   * refusal by the log is not thrown: the stop stays owed, is tried again
   * before the next event, and is in every stop report. If only the stop is
   * refused, a cancel is still worth recording. If the stop goes in behind
   * events this executor has not seen, or the log holds another executor's,
   * this one is lost: its state lacks them.
   * @throws when it is not known whether the log holds it: nothing else can be written now
   */
  async #logStop(): Promise<void> {
    const owed = this.#unlogged;
    if (!owed) return;
    let place = owed.ticket ? await this.#findStop(owed.ticket) : null;
    let written = true;
    owed.ticket = null;
    if (place === null) {
      const ticket = {};
      owed.ticket = ticket;
      try {
        ({ place, written } = await this.#d.log.appendStop(owed.e, ticket));
      } catch {
        place = await this.#findStop(ticket);
      }
      owed.ticket = null;
      if (place === null) return;
    }
    this.#unlogged = null;
    if (written && place === this.#seen + 1 && !this.#unsure && !this.#lost) this.#took(owed.e);
    else
      this.#lost ??= new LogConflict(
        `order log: the stop is event ${String(place)}, and this executor has seen ${String(this.#seen)}`,
      );
  }

  /** The log's `placeOf`: a failure is a fault of the log. */
  async #findStop(ticket: object): Promise<number | null> {
    try {
      return await this.#d.log.placeOf(ticket);
    } catch (x) {
      throw new LogFailure(x);
    }
  }

  /** Append one event; when the outcome is not known, find it out before anything else happens. */
  async #append(given: ExecEvent): Promise<void> {
    // Checked before it is written: a malformed event reaches neither the log nor the state.
    const e = copyEvent(given);
    const after = this.#seen;
    const ticket = {};
    try {
      await this.#d.log.append(e, after, ticket);
      this.#took(e);
      apply(this.#s, e);
    } catch (x) {
      if (x instanceof LogConflict) {
        this.#lost = x;
        throw x;
      }
      this.#unsure = { e, after, ticket };
      if (!(await this.#settle())) throw new LogFailure(x);
    }
  }

  #took(e: ExecEvent): void {
    this.#seen += 1;
    if (e.type === "attempt") this.#attemptPlace.set(e.key, this.#seen);
  }

  /**
   * Find out whether a write of unknown outcome is in the log. If it is, the
   * state takes it, and the one that asked for it goes on as if it had been
   * told so. If it is not, it is forgotten here: should it arrive later, the
   * next append meets it and is refused.
   * @returns whether it is in the log
   * @throws when this cannot be found out: nothing is written until it is
   */
  async #settle(): Promise<boolean> {
    const u = this.#unsure;
    if (!u) return false;
    const landed = await this.#holds(u.after, u.ticket);
    this.#unsure = null;
    if (!landed) return false;
    this.#took(u.e);
    apply(this.#s, u.e);
    return true;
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
      // Bought, by the venue's word and the operator's, though no record shows it.
      for (const o of others) if (o.intent.contractId === i.contractId) held += acceptedQty(o);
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
    type Buy = Pick<RecordedFill, "contractId" | "qty" | "priceMicro" | "feeMicro" | "countsAt">;
    const paid = (fs: readonly Buy[]): Micro =>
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
    /** Unread fills an operator accepted: bought at the limit with the highest fee, when they were accepted. */
    const accepted = (): Buy[] =>
      others.flatMap((o) => {
        const qty = acceptedQty(o);
        if (qty === 0n || o.accepted === null) return [];
        const { contractId, limitPriceMicro: priceMicro } = o.intent;
        const feeMicro = worst(o.intent, qty) - notionalMicro(priceMicro, qty);
        return [
          {
            contractId,
            qty,
            priceMicro,
            feeMicro,
            countsAt: Math.max(o.accepted.at, o.attemptedAt),
          },
        ];
      });
    let assumed: Buy[];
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
      for (const f of assumed) if (f.contractId === contractId) held += f.qty;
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
      assumed = accepted();
    } catch {
      // The venue's fee rules give no fee, so the most the order can cost is not known.
      return "limit:fees_unusable";
    }
    const buys: Buy[] = [
      ...ids.flatMap((id) => (this.#s.fills.get(id) ?? []).filter((f) => f.side === "buy")),
      ...assumed,
    ];
    if (costHeld(i.contractId) + comingSame > caps.position) return "limit:policy_position";
    const dayStart = Math.floor(now / DAY) * DAY;
    if (paid(buys.filter((f) => f.countsAt >= dayStart)) + next > caps.day)
      return "limit:policy_day";
    if (paid(buys.filter((f) => f.countsAt >= now - 7 * DAY)) + next > caps.week)
      return "limit:policy_week";
    const contracts = new Set([
      ...ids.flatMap((id) => [...this.#holdings(id).held.keys()]),
      ...assumed.map((f) => f.contractId),
    ]);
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
    // One step: the limits are checked against every event before this intent, and against no other.
    const first = await this.#write((): ExecEvent | null => {
      // Its intent was in the log after all: an earlier write of it had not been confirmed.
      if (this.#s.orders.has(i.key)) return null;
      const why = this.#refusal(i, null);
      return why === null
        ? { type: "intent", key: i.key, intent: i, at: this.#now() }
        : { type: "blocked", key: i.key, reason: why, at: this.#now() };
    });
    if (first === null) return this.#submit(i);
    if (first.type === "blocked") return { accepted: false, key: i.key, reason: first.reason };
    const o = this.#s.orders.get(i.key);
    if (!o) throw new Error("intent not recorded");
    const refused = await this.#drive(o);
    return this.#outcome(o, refused);
  }

  async #block(key: string, reason: string, o?: LocalOrder): Promise<SubmitOutcome> {
    await this.#write(() => ({ type: "blocked", key, reason, at: this.#now() }));
    return o ? { accepted: false, key, reason, order: view(o) } : { accepted: false, key, reason };
  }

  #outcome(o: LocalOrder, refused: string | null): SubmitOutcome {
    if (refused !== null) return { accepted: false, key: o.key, reason: refused, order: view(o) };
    // An order that will never be sent is not reported as accepted.
    if (o.abandoned !== null && !isVenueStatus(o.status))
      return { accepted: false, key: o.key, reason: `abandoned:${o.abandoned}`, order: view(o) };
    return { accepted: true, order: view(o) };
  }

  /** Record that an order the venue does not hold will never be sent (again). */
  async #abandonUnplaced(o: LocalOrder, reason: string): Promise<void> {
    await this.#write(() =>
      o.abandoned === null && (o.status === "pending" || o.status === "not_placed")
        ? { type: "abandoned", key: o.key, reason, at: this.#now() }
        : null,
    );
  }

  /** Record that the venue, asked just now, holds nothing under the key. */
  async #absent(o: LocalOrder): Promise<void> {
    await this.#write(() =>
      !isVenueStatus(o.status) && o.status !== "not_placed"
        ? { type: "absent", key: o.key, at: this.#now() }
        : null,
    );
  }

  /**
   * What happens to an order next, decided in one step with writing it: the
   * attempt to send it, a refusal, or that it will never be sent.
   * @returns null when it is not waiting to be sent
   */
  #nextStep(o: LocalOrder, venue: VenueExecutionAdapter): ExecEvent | null {
    if ((o.status !== "pending" && o.status !== "not_placed") || o.abandoned !== null) return null;
    const at = this.#now();
    const never = (reason: string): ExecEvent => ({ type: "abandoned", key: o.key, reason, at });
    if (o.cancelRequested || this.#cancelAsked.has(o.key)) return never("cancel_requested");
    // "Absent" after a timeout is not "will never exist": the request may still land. Only a venue
    // that refuses a second order under the same client id makes sending the key again safe.
    const unique: unknown = venue.uniqueClientOrderIds;
    if ((o.inDoubt || o.attemptOpen) && unique !== true)
      return never("unknown_fate_without_unique_client_ids");
    // Every check, again, immediately before this send (a first one or a resumed one).
    const why = this.#refusal(o.intent, o.key);
    if (why === "emergency_stop" || why === "expired") return never(why);
    if (why !== null) return { type: "blocked", key: o.key, reason: why, at };
    return {
      type: "attempt",
      key: o.key,
      attempt: o.attempts + 1,
      windowMs: this.#window,
      at,
    };
  }

  /**
   * Whether an order whose attempt is logged may still be sent. Writing the
   * attempt took time. The limits hold, since every write after it counted
   * it. What can have changed is read again: a stop and a cancel (both count
   * from the moment they are asked for), the expiry and the landing window.
   * No other event of this order can have been taken in between: the next
   * write starts only after this.
   */
  #sendable(o: LocalOrder, loggedAt: number): boolean {
    const now = this.#clock();
    return (
      now !== null &&
      now >= loggedAt &&
      now - loggedAt <= this.#window &&
      o.intent.validUntil > now &&
      !this.#unwanted(o)
    );
  }

  /** Whether a stop is in force or a cancel of the order was asked for, logged or not. */
  #unwanted(o: LocalOrder): boolean {
    return this.#s.stopped !== null || o.cancelRequested || this.#cancelAsked.has(o.key);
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
      const step = await this.#write(() => this.#nextStep(o, venue));
      // An earlier attempt was in the log after all, unconfirmed until now: the venue is asked first.
      if (step === null && o.status === "unknown") continue;
      if (step?.type === "blocked") refused = step.reason;
      if (step?.type !== "attempt") break;
      sends += 1;
      // From here to the call nothing is waited for: what is checked is what is sent.
      if (!this.#sendable(o, step.at)) {
        await this.#write(() => ({ type: "not_sent", key: o.key, at: this.#now() }));
        continue;
      }
      const res = await venue.submitOrder({
        clientOrderId: o.key,
        contractId: o.intent.contractId,
        side: o.intent.side,
        qty: o.intent.qty,
        limitPriceMicro: o.intent.limitPriceMicro,
        tif: o.intent.tif,
      });
      // A stop or a cancel asked for meanwhile found nothing to withdraw. It is withdrawn before the
      // log is waited for: read back and logged below.
      if (this.#unwanted(o)) await venue.withdrawOrder(o.key).catch(() => undefined);
      if (res.ok) await this.#adopt(o, res.value.order, false, true);
      else {
        const type = res.error === "outage" ? "not_sent" : "timed_out";
        await this.#write(() => ({ type, key: o.key, at: this.#now() }));
      }
    }
    if (o.status === "unknown") await this.#resolve(o, venue);
    // A stop or a cancel that arrived while the order was in flight still closes it.
    if (this.#unwanted(o) && o.status === "open") await this.#cancel(o);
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
    return this.#take(o, res.value);
  }

  /** Take what the venue says it holds under an order's key: this order, another one, or none. */
  async #take(
    o: LocalOrder,
    found: readonly VenueOrder[],
  ): Promise<"found" | "absent" | "mismatch"> {
    const own = this.#own(o, found);
    if (own) return (await this.#adopt(o, own, true)) ? "found" : "mismatch";
    if (found.length > 0) {
      if (o.venueOrderId === null) await this.#mismatch(o, false);
      return "mismatch";
    }
    await this.#absent(o);
    return "absent";
  }

  /**
   * The venue holds an order under the key that is not the order asked for.
   * It is not adopted; the local order is recorded as not placed and is
   * never sent again. Reconciliation reports the venue's order.
   */
  async #mismatch(o: LocalOrder, fromSubmit: boolean): Promise<void> {
    // The submit answer returned another order, so this attempt placed nothing.
    if (fromSubmit)
      await this.#write(() =>
        isVenueStatus(o.status) ? null : { type: "not_sent", key: o.key, at: this.#now() },
      );
    else await this.#absent(o);
    await this.#write(() =>
      o.abandoned === MISMATCH
        ? null
        : { type: "abandoned", key: o.key, reason: MISMATCH, at: this.#now() },
    );
  }

  /**
   * Take the venue's description of an order as the local order's state.
   * @param confirmed true for a look-up's answer; false for a submit or cancel answer
   * @returns false when the venue order is not this order (nothing is taken from it)
   */
  async #adopt(
    o: LocalOrder,
    vo: VenueOrder,
    confirmed: boolean,
    fromSubmit = false,
  ): Promise<boolean> {
    if (!isOrderOf(o.intent, vo)) {
      if (o.venueOrderId === null) await this.#mismatch(o, fromSubmit);
      return false;
    }
    await this.#write(() =>
      o.venueOrderId === null
        ? { type: "acked", key: o.key, venueOrderId: vo.venueOrderId, at: this.#now() }
        : null,
    );
    // A second venue order under the key is a duplicate, not this order; reconciliation reports it.
    if (o.venueOrderId !== vo.venueOrderId) return false;
    await this.#write(() => {
      if (confirmed) {
        // A finished order read back from the venue does not reopen.
        if (o.confirmed && isTerminal(o.status) && !isTerminal(vo.status)) return null;
      } else if (isTerminal(o.status) || o.confirmed || vo.filledQty < o.venueFilledQty) {
        // A submit or cancel answer can arrive late: it never replaces a finished or read-back state.
        return null;
      }
      const final = confirmed && vo.status !== "open";
      if (
        o.status === vo.status &&
        o.venueSaysQty === vo.filledQty &&
        o.rejectReason === vo.rejectReason &&
        !(final && !o.confirmed)
      )
        return null;
      return {
        type: "venue_state",
        key: o.key,
        status: vo.status,
        venueFilledQty: vo.filledQty,
        rejectReason: vo.rejectReason,
        confirmed,
        at: this.#now(),
      };
    });
    return true;
  }

  async #cancel(o: LocalOrder): Promise<void> {
    const venue = this.#venues.get(o.intent.venueId);
    if (!venue) return;
    if (isTerminal(o.status)) return;
    // Logged before any venue call: a cancel is owed from now on, whatever the venue answers.
    await this.#write(() =>
      o.cancelRequested ? null : { type: "cancel_requested", key: o.key, at: this.#now() },
    );
    if (o.status === "unknown") await this.#resolve(o, venue);
    if (o.status === "pending" || o.status === "not_placed") {
      // Not at the venue: it must never be sent. (If a timed-out request lands later, reconcile cancels it.)
      await this.#abandonUnplaced(o, "cancel_requested");
      return;
    }
    if (o.status !== "open") return;
    const res = await venue.withdrawOrder(o.key);
    if (!res.ok) return;
    // The cancel answer is not final (a fill made just before does not show in it): read the order back.
    const back = await this.#resolve(o, venue);
    if (back !== "found" && res.value.order) await this.#adopt(o, res.value.order, false);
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
      await this.#write(() => {
        const local = this.#s.orders.get(f.clientOrderId);
        const matched =
          local !== undefined &&
          local.intent.venueId === venueId &&
          local.intent.side === f.side &&
          local.intent.contractId === f.contractId &&
          local.abandoned !== MISMATCH &&
          (local.venueOrderId === null || local.venueOrderId === f.venueOrderId);
        const key = matched ? f.clientOrderId : null;
        return { type: "fill", venueId, key, fill: f, at: this.#now() };
      });
    }
    this.#readTo.set(venueId, read.readTo);
    if (read.cursor > cursor)
      await this.#write(() => ({ type: "cursor", venueId, seq: read.cursor, at: this.#now() }));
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
      if (this.#s.stopped) await this.#abandonUnplaced(o, "emergency_stop");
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
      await this.#take(o, res.value);
      if (o.status !== before) corrected.push(o.key);
      if (o.status === "open" && (o.cancelRequested || this.#s.stopped)) {
        await this.#cancel(o);
        if (!(isTerminal(o.status) && o.confirmed)) complete = false;
      }
    }
    // Reported on every pass for as long as it lasts: such an order holds its share of the limits.
    // One written off holds none, and is reported again only if it lands.
    for (const o of mine)
      if (mayStillLand(o) && maybeLive(o))
        note(
          "may_still_land",
          o.key,
          "the send timed out and the venue did not hold the order when asked; it may still land, and it counts against the limits until it is found or written off",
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
      if (landedAfterWriteOff(o))
        note(
          "landed_after_write_off",
          o.key,
          `written off by ${o.writtenOff?.operator ?? ""} and at the venue after all: ${o.status}, ${String(o.filledQty)} filled; it counts against the limits again`,
        );
      if (o.venueSaysQty < o.venueFilledQty)
        note(
          "venue_fill_reduced",
          o.key,
          `the venue said ${String(o.venueFilledQty)} filled and now says ${String(o.venueSaysQty)}; the larger number counts`,
        );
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
