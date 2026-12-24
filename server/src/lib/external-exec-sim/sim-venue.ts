/**
 * EXEC-03 — the simulated venue: the only implementation of
 * `VenueExecutionAdapter`. Everything is in memory; there is no network,
 * no signing and no credential. Time comes from the injected clock.
 *
 * Matching: an order fills against the opposite side of the book at the
 * book's prices, never beyond its limit; an IOC remainder is cancelled, a
 * GTC remainder rests and fills at its own limit price when a later book
 * crosses it. A buy must be fully funded when it is accepted (fills, fees
 * and the resting remainder); a sell must be covered by the position.
 * Fees come from the costs module through `feeMicro`.
 *
 * Failure injection is scripted: each call of an operation takes the next
 * scripted fault for that operation, if any. The faults:
 *  - `outage`           the call is refused; nothing was processed;
 *  - `timeout`          no answer; `applied` says whether the venue processed
 *                       the request anyway (the caller is not told);
 *  - `duplicate_ack`    the order's acknowledgement (and any immediate fill
 *                       report) is delivered twice on the record feed;
 *  - `partial_fill`     the order fills at most `maxQty` now, whatever the book holds;
 *  - `reject`           the venue rejects the order;
 *  - `late_fill`        on a cancel: the venue fills `qty` first, and its
 *                       cancel answer does not show that fill;
 *  - `stale_quote`      the quote is `ageMs` old and shows the previous book;
 *  - `delayed_apply`    the submit times out and the venue holds nothing; it
 *                       processes the request only after `afterCalls` further
 *                       calls have been answered (a look-up in between says
 *                       the order is absent, and it lands afterwards);
 *  - `pass`             this call is served normally (to position later faults).
 *
 * The guard. A venue is a frozen object of closures over state that nothing
 * outside this file can reach, registered in a module-scope set. It has no
 * class to subclass, its methods cannot be reassigned and its prototype
 * cannot be swapped; a copy, a wrapper or a proxy of it is not registered.
 * `isSimulatedVenue` is therefore true only for an object whose every method
 * is the simulator's own.
 *
 * What the guard does not stop: code in the same process that rewrites a
 * global built-in the check relies on (a patched `WeakSet.prototype.has`
 * that answers true defeats it). No guard inside a module can stop that.
 */

import type { FeeParams } from "../costs/schedule.ts";
import type {
  CancelOutcome,
  Clock,
  Level,
  Micro,
  OrderRequest,
  SubmitAck,
  VenueBalances,
  VenueError,
  VenueEvent,
  VenueExecutionAdapter,
  VenueFill,
  VenueOrder,
  VenueOrderStatus,
  VenueQuote,
  VenueResult,
} from "./types.ts";
import { feeMicro, MAX_QTY, minBig, notionalMicro, PRICE_SCALE } from "./units.ts";

export type SimOp =
  | "quote"
  | "submit"
  | "cancel"
  | "findOrders"
  | "listOpenOrders"
  | "listEvents"
  | "balances";

export type Fault =
  | { readonly op: SimOp; readonly kind: "pass" }
  | { readonly op: SimOp; readonly kind: "outage" }
  | { readonly op: SimOp; readonly kind: "timeout"; readonly applied: boolean }
  | { readonly op: "submit"; readonly kind: "duplicate_ack" }
  | { readonly op: "submit"; readonly kind: "partial_fill"; readonly maxQty: bigint }
  | { readonly op: "submit"; readonly kind: "reject"; readonly reason: string }
  | { readonly op: "submit"; readonly kind: "delayed_apply"; readonly afterCalls: number }
  | { readonly op: "cancel"; readonly kind: "late_fill"; readonly qty: bigint }
  | { readonly op: "quote"; readonly kind: "stale_quote"; readonly ageMs: number };

export interface SimVenueConfig {
  readonly venueId: string;
  readonly clock: Clock;
  /** Fee rules as data (a Task 016 schedule version's parameters). */
  readonly feeParams: FeeParams;
  readonly feeScheduleRef: string;
  readonly settlementMs: number;
  readonly quoteTtlMs: number;
  readonly startingCashMicro: Micro;
  readonly startingPositions?: Readonly<Record<string, bigint>>;
  /**
   * Whether the venue refuses a second order under a client order id it has
   * seen (it returns the first). Default true. With false, only the caller's
   * own look-up-before-retry prevents a duplicate.
   */
  readonly uniqueClientOrderIds?: boolean;
}

/** What the venue actually holds: the ground truth a test compares against. */
export interface VenueTruth {
  readonly orders: readonly VenueOrder[];
  readonly fills: readonly VenueFill[];
  readonly cashMicro: Micro;
  readonly positions: Readonly<Record<string, bigint>>;
  /** Submits that timed out and have not reached the venue yet (`delayed_apply`). */
  readonly delayed: number;
}

/**
 * A simulated venue: the adapter, and the controls a test drives it with.
 * Made only by `createSimulatedVenue`.
 */
export interface SimulatedVenue extends VenueExecutionAdapter {
  /** Replace a contract's book; resting orders the new book crosses fill at their limit. */
  setBook(contractId: string, bids: readonly Level[], asks: readonly Level[]): void;
  /** Script faults: each is used by the next call of its operation, in order. */
  inject(...faults: readonly Fault[]): void;
  /** Drop the scripted faults. A delayed submit is a request in flight, not a fault: it stays. */
  clearFaults(): void;
  /**
   * Hold the answer to the next call of an operation (a submit or cancel is
   * processed first, then waits; a read waits before reading).
   * @returns the function that releases it
   */
  holdNext(op: SimOp): () => void;
  /** Let every delayed submit reach the venue now. */
  landDelayed(): void;
  truth(): VenueTruth;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Order = Mutable<VenueOrder>;
interface Book {
  bids: Level[];
  asks: Level[];
  prev: { bids: Level[]; asks: Level[] } | null;
}

const registry = new WeakSet<object>();

/**
 * Whether an object is a venue created by `createSimulatedVenue`.
 * @param x anything
 */
export function isSimulatedVenue(x: unknown): x is SimulatedVenue {
  return typeof x === "object" && x !== null && registry.has(x);
}

const outage = (op: SimOp): VenueError => ({
  ok: false,
  error: "outage",
  detail: `${op}: simulated outage`,
});
const timeout = (op: SimOp): VenueError => ({
  ok: false,
  error: "timeout",
  detail: `${op}: simulated timeout, outcome unknown`,
});
const ok = <T>(value: T): VenueResult<T> => ({ ok: true, value });
const level = (priceMicro: Micro, qty: bigint): Level => Object.freeze({ priceMicro, qty });
/** A book side as the venue keeps it: its own frozen levels, validated, empty levels dropped. */
const sorted = (ls: readonly Level[], dir: "asc" | "desc"): Level[] =>
  ls
    .map((l) => {
      if (typeof l.priceMicro !== "bigint" || typeof l.qty !== "bigint")
        throw new Error("setBook: a level's price and quantity must be bigints");
      if (l.priceMicro <= 0n || l.priceMicro >= PRICE_SCALE || l.qty < 0n || l.qty > MAX_QTY)
        throw new Error("setBook: a level's price or quantity is out of range");
      return level(l.priceMicro, l.qty);
    })
    .filter((l) => l.qty > 0n)
    .sort((a, b) =>
      a.priceMicro === b.priceMicro
        ? 0
        : (a.priceMicro < b.priceMicro ? -1 : 1) * (dir === "asc" ? 1 : -1),
    );

const OPS: readonly SimOp[] = [
  "quote",
  "submit",
  "cancel",
  "findOrders",
  "listOpenOrders",
  "listEvents",
  "balances",
];

/** A frozen copy of a fault, checked: a malformed fault throws rather than bending the venue. */
function checkedFault(f: Fault): Fault {
  const bad = (why: string): never => {
    throw new Error(`inject: ${why}`);
  };
  if (!OPS.includes(f.op)) bad("unknown operation");
  const only = (op: SimOp): void => {
    if (f.op !== op) bad(`${f.kind} applies to ${op} only`);
  };
  const count = (x: unknown): x is bigint => typeof x === "bigint" && x >= 0n && x <= MAX_QTY;
  switch (f.kind) {
    case "pass":
    case "outage":
      return Object.freeze({ op: f.op, kind: f.kind });
    case "timeout":
      if (typeof f.applied !== "boolean") bad("timeout needs applied: true or false");
      return Object.freeze({ op: f.op, kind: f.kind, applied: f.applied });
    case "duplicate_ack":
      only("submit");
      return Object.freeze({ op: f.op, kind: f.kind });
    case "partial_fill":
      only("submit");
      if (!count(f.maxQty)) bad("partial_fill needs a quantity of zero or more");
      return Object.freeze({ op: f.op, kind: f.kind, maxQty: f.maxQty });
    case "reject":
      only("submit");
      if (typeof f.reason !== "string") bad("reject needs a reason");
      return Object.freeze({ op: f.op, kind: f.kind, reason: f.reason });
    case "delayed_apply":
      only("submit");
      if (!Number.isInteger(f.afterCalls) || f.afterCalls < 1 || f.afterCalls > 1_000)
        bad("delayed_apply needs a whole number of calls, one or more");
      return Object.freeze({ op: f.op, kind: f.kind, afterCalls: f.afterCalls });
    case "late_fill":
      only("cancel");
      if (!count(f.qty)) bad("late_fill needs a quantity of zero or more");
      return Object.freeze({ op: f.op, kind: f.kind, qty: f.qty });
    case "stale_quote":
      only("quote");
      if (!Number.isFinite(f.ageMs) || f.ageMs < 0) bad("stale_quote needs an age of zero or more");
      return Object.freeze({ op: f.op, kind: f.kind, ageMs: f.ageMs });
    default:
      return bad("unknown fault");
  }
}

/** The venue's state and behaviour. Not exported: the only way to one is `createSimulatedVenue`. */
class SimCore implements VenueExecutionAdapter {
  readonly mode = "simulation" as const;
  readonly venueId: string;
  readonly uniqueClientOrderIds: boolean;
  readonly feeParams: FeeParams;
  readonly #cfg: SimVenueConfig;
  readonly #books = new Map<string, Book>();
  readonly #orders: Order[] = [];
  readonly #fills: VenueFill[] = [];
  readonly #events: VenueEvent[] = [];
  readonly #faults = new Map<SimOp, Fault[]>();
  readonly #holds = new Map<SimOp, Promise<void>[]>();
  readonly #positions = new Map<string, bigint>();
  readonly #delayed: { req: OrderRequest; calls: number }[] = [];
  #cash: Micro;
  #seq = 0;
  #orderN = 0;
  #fillN = 0;

  constructor(given: SimVenueConfig) {
    // A copy: changing the caller's configuration object afterwards changes nothing.
    const cfg: SimVenueConfig = Object.freeze({
      ...given,
      startingPositions: Object.freeze({ ...given.startingPositions }),
      feeParams: Object.freeze({ ...given.feeParams }),
    });
    if (typeof cfg.venueId !== "string" || cfg.venueId === "")
      throw new Error("createSimulatedVenue: a venue id is required");
    if (typeof cfg.startingCashMicro !== "bigint" || cfg.startingCashMicro < 0n)
      throw new Error("createSimulatedVenue: starting cash must be zero or more");
    if (!Number.isFinite(cfg.quoteTtlMs) || !Number.isFinite(cfg.settlementMs))
      throw new Error("createSimulatedVenue: quote lifetime and settlement time must be finite");
    for (const v of Object.values(cfg.startingPositions ?? {}))
      if (typeof v !== "bigint" || v < 0n)
        throw new Error("createSimulatedVenue: a starting position must be zero or more");
    this.#cfg = cfg;
    this.venueId = cfg.venueId;
    this.uniqueClientOrderIds = cfg.uniqueClientOrderIds !== false;
    this.feeParams = cfg.feeParams;
    this.#cash = cfg.startingCashMicro;
    for (const [k, v] of Object.entries(cfg.startingPositions ?? {})) this.#positions.set(k, v);
  }

  // ── test controls (not part of the adapter interface) ──────────────────

  setBook(contractId: string, bids: readonly Level[], asks: readonly Level[]): void {
    const old = this.#books.get(contractId);
    this.#books.set(contractId, {
      bids: sorted(bids, "desc"),
      asks: sorted(asks, "asc"),
      prev: old ? { bids: old.bids, asks: old.asks } : null,
    });
    this.#matchResting(contractId);
  }

  inject(...faults: readonly Fault[]): void {
    const checked = faults.map(checkedFault);
    for (const f of checked) this.#faults.set(f.op, [...(this.#faults.get(f.op) ?? []), f]);
  }

  clearFaults(): void {
    this.#faults.clear();
  }

  landDelayed(): void {
    for (const d of this.#delayed.splice(0)) this.#place(d.req, undefined);
  }

  holdNext(op: SimOp): () => void {
    let release: () => void = () => undefined;
    const p = new Promise<void>((res) => {
      release = res;
    });
    this.#holds.set(op, [...(this.#holds.get(op) ?? []), p]);
    return release;
  }

  truth(): VenueTruth {
    return {
      orders: this.#orders.map((o) => ({ ...o })),
      fills: [...this.#fills],
      cashMicro: this.#cash,
      positions: this.#positionRecord(),
      delayed: this.#delayed.length,
    };
  }

  // ── the adapter ────────────────────────────────────────────────────────

  async getQuote(contractId: string): Promise<VenueResult<VenueQuote>> {
    const f = this.#next("quote");
    await this.#held("quote");
    if (f?.kind === "outage") return outage("quote");
    if (f?.kind === "timeout") return timeout("quote");
    const now = this.#cfg.clock.now();
    const book = this.#books.get(contractId);
    const stale = f?.kind === "stale_quote";
    const shown = stale ? (book?.prev ?? book) : book;
    const quotedAt = stale ? now - f.ageMs : now;
    return ok({
      venueId: this.venueId,
      mode: "simulation",
      contractId,
      bids: shown ? shown.bids.map((l) => level(l.priceMicro, l.qty)) : [],
      asks: shown ? shown.asks.map((l) => level(l.priceMicro, l.qty)) : [],
      quotedAt,
      expiresAt: quotedAt + this.#cfg.quoteTtlMs,
      feeParams: this.#cfg.feeParams,
      feeScheduleRef: this.#cfg.feeScheduleRef,
      settlementMs: this.#cfg.settlementMs,
    });
  }

  async submitOrder(req: OrderRequest): Promise<VenueResult<SubmitAck>> {
    const f = this.#next("submit");
    if (f?.kind === "outage") return outage("submit");
    if (f?.kind === "timeout" && !f.applied) return timeout("submit");
    if (f?.kind === "delayed_apply") {
      this.#delayed.push({ req: Object.freeze({ ...req }), calls: f.afterCalls });
      await this.#held("submit");
      return timeout("submit");
    }
    const ack = this.#place(req, f);
    await this.#held("submit");
    if (f?.kind === "timeout") return timeout("submit");
    return ok(ack);
  }

  async withdrawOrder(clientOrderId: string): Promise<VenueResult<CancelOutcome>> {
    const f = this.#next("cancel");
    if (f?.kind === "outage") return outage("cancel");
    if (f?.kind === "timeout" && !f.applied) return timeout("cancel");
    const outcome = this.#cancel(clientOrderId, f?.kind === "late_fill" ? f.qty : 0n);
    await this.#held("cancel");
    if (f?.kind === "timeout") return timeout("cancel");
    return ok(outcome);
  }

  async findOrders(clientOrderId: string): Promise<VenueResult<readonly VenueOrder[]>> {
    const e = await this.#read("findOrders");
    if (e) return e;
    return ok(this.#orders.filter((o) => o.clientOrderId === clientOrderId).map((o) => ({ ...o })));
  }

  async listOpenOrders(): Promise<VenueResult<readonly VenueOrder[]>> {
    const e = await this.#read("listOpenOrders");
    if (e) return e;
    return ok(this.#orders.filter((o) => o.status === "open").map((o) => ({ ...o })));
  }

  async listEvents(afterSeq: number): Promise<VenueResult<readonly VenueEvent[]>> {
    const e = await this.#read("listEvents");
    if (e) return e;
    return ok(this.#events.filter((x) => x.seq > afterSeq));
  }

  async getBalances(): Promise<VenueResult<VenueBalances>> {
    const e = await this.#read("balances");
    if (e) return e;
    return ok({
      cashMicro: this.#cash,
      reservedCashMicro: this.#reservedCash(),
      positions: this.#positionRecord(),
      reservedPositions: this.#reservedPositionRecord(),
      asOf: this.#cfg.clock.now(),
    });
  }

  // ── internals ──────────────────────────────────────────────────────────

  /**
   * The start of every adapter call: a delayed submit whose count has run
   * out reaches the venue now; the others are one call nearer.
   */
  #next(op: SimOp): Fault | undefined {
    const due = this.#delayed.filter((d) => d.calls <= 0);
    for (const d of this.#delayed) d.calls -= 1;
    for (const d of due) {
      this.#delayed.splice(this.#delayed.indexOf(d), 1);
      this.#place(d.req, undefined);
    }
    const q = this.#faults.get(op);
    const f = q?.shift();
    return f?.kind === "pass" ? undefined : f;
  }

  async #held(op: SimOp): Promise<void> {
    const h = this.#holds.get(op)?.shift();
    if (h) await h;
    else await Promise.resolve();
  }

  async #read(op: SimOp): Promise<VenueError | null> {
    const f = this.#next(op);
    await this.#held(op);
    if (f?.kind === "outage") return outage(op);
    if (f?.kind === "timeout") return timeout(op);
    return null;
  }

  /** Contracts by id, zeros left out. `fromEntries` keeps an id such as "__proto__" as data. */
  #byContract(of: (contractId: string) => bigint): Record<string, bigint> {
    return Object.fromEntries(
      [...this.#positions.keys()]
        .sort()
        .map((k) => [k, of(k)] as const)
        .filter(([, v]) => v !== 0n),
    );
  }

  #positionRecord(): Record<string, bigint> {
    return this.#byContract((k) => this.#positions.get(k) ?? 0n);
  }

  #reservedPositionRecord(): Record<string, bigint> {
    return this.#byContract((k) => this.#reservedPosition(k));
  }

  /** What open buys hold back: the unfilled part at the limit, and the maker fee it would pay. */
  #reservedCash(except?: Order): Micro {
    const p = this.#cfg.feeParams;
    return this.#orders
      .filter((o) => o.status === "open" && o.side === "buy" && o !== except)
      .reduce(
        (a, o) =>
          a +
          notionalMicro(o.limitPriceMicro, o.qty - o.filledQty) +
          feeMicro(p, o.qty - o.filledQty, o.limitPriceMicro, "maker"),
        0n,
      );
  }

  /**
   * The most of `want` a resting order can fill at its limit as a maker
   * without the account's cash going below what other open buys reserve
   * (and so never below zero). A sell needs no cash.
   */
  #fundable(o: Order, want: bigint): bigint {
    if (o.side === "sell" || want <= 0n) return want < 0n ? 0n : want;
    const p = this.#cfg.feeParams;
    const free = this.#cash - this.#reservedCash(o);
    const cost = (q: bigint): Micro =>
      notionalMicro(o.limitPriceMicro, q) + feeMicro(p, q, o.limitPriceMicro, "maker");
    if (cost(want) <= free) return want;
    let lo = 0n;
    let hi = want;
    while (lo < hi) {
      const mid = (lo + hi + 1n) / 2n;
      if (cost(mid) <= free) lo = mid;
      else hi = mid - 1n;
    }
    return lo;
  }

  #reservedPosition(contractId: string): bigint {
    return this.#orders
      .filter((o) => o.status === "open" && o.side === "sell" && o.contractId === contractId)
      .reduce((a, o) => a + (o.qty - o.filledQty), 0n);
  }

  #emit(e: { type: "ack"; order: Order } | { type: "fill"; fill: VenueFill }): void {
    this.#seq += 1;
    this.#events.push(
      Object.freeze(
        e.type === "fill"
          ? { seq: this.#seq, type: "fill" as const, fill: e.fill }
          : {
              seq: this.#seq,
              type: "ack" as const,
              venueOrderId: e.order.venueOrderId,
              clientOrderId: e.order.clientOrderId,
              at: e.order.acceptedAt,
            },
      ),
    );
  }

  #fill(o: Order, priceMicro: Micro, qty: bigint, liquidity: "taker" | "maker"): VenueFill {
    const fee = feeMicro(this.#cfg.feeParams, qty, priceMicro, liquidity);
    const gross = notionalMicro(priceMicro, qty);
    const pos = this.#positions.get(o.contractId) ?? 0n;
    if (o.side === "buy") {
      this.#cash -= gross + fee;
      this.#positions.set(o.contractId, pos + qty);
    } else {
      this.#cash += gross - fee;
      this.#positions.set(o.contractId, pos - qty);
    }
    this.#fillN += 1;
    const fill: VenueFill = Object.freeze({
      fillId: `${this.venueId}-f${String(this.#fillN)}`,
      venueOrderId: o.venueOrderId,
      clientOrderId: o.clientOrderId,
      contractId: o.contractId,
      side: o.side,
      qty,
      priceMicro,
      feeMicro: fee,
      liquidity,
      at: this.#cfg.clock.now(),
    });
    this.#fills.push(fill);
    o.filledQty += qty;
    if (o.filledQty === o.qty) o.status = "filled";
    this.#emit({ type: "fill", fill });
    return fill;
  }

  /** Take up to `want` from the levels a limit allows; returns the takes and the levels left. */
  #walk(
    levels: readonly Level[],
    side: "buy" | "sell",
    limit: Micro,
    want: bigint,
  ): { takes: Level[]; left: Level[] } {
    const takes: Level[] = [];
    const left: Level[] = [];
    let rem = want;
    for (const l of levels) {
      const crosses = side === "buy" ? l.priceMicro <= limit : l.priceMicro >= limit;
      const take = crosses ? minBig(rem, l.qty) : 0n;
      if (take > 0n) takes.push(level(l.priceMicro, take));
      if (l.qty - take > 0n) left.push(level(l.priceMicro, l.qty - take));
      rem -= take;
    }
    return { takes, left };
  }

  #place(req: OrderRequest, f: Fault | undefined): SubmitAck {
    if (this.#cfg.uniqueClientOrderIds !== false) {
      const seen = this.#orders.find((o) => o.clientOrderId === req.clientOrderId);
      if (seen) return { order: { ...seen }, duplicate: true };
    }
    this.#orderN += 1;
    const o: Order = {
      venueOrderId: `${this.venueId}-o${String(this.#orderN)}`,
      clientOrderId: req.clientOrderId,
      contractId: req.contractId,
      side: req.side,
      qty: req.qty,
      limitPriceMicro: req.limitPriceMicro,
      tif: req.tif,
      status: "open",
      filledQty: 0n,
      rejectReason: null,
      acceptedAt: this.#cfg.clock.now(),
    };
    const reject = (reason: string): SubmitAck => {
      o.status = "rejected";
      o.rejectReason = reason;
      this.#orders.push(o);
      return { order: { ...o }, duplicate: false };
    };
    if (f?.kind === "reject") return reject(f.reason);
    const book = this.#books.get(req.contractId);
    if (!book) return reject("unknown_contract");
    if (
      req.qty <= 0n ||
      req.qty > MAX_QTY ||
      req.limitPriceMicro <= 0n ||
      req.limitPriceMicro >= PRICE_SCALE
    )
      return reject("invalid_order");
    const want = f?.kind === "partial_fill" ? minBig(f.maxQty, req.qty) : req.qty;
    const levels = req.side === "buy" ? book.asks : book.bids;
    const { takes, left } = this.#walk(levels, req.side, req.limitPriceMicro, want);
    const taken = takes.reduce((a, t) => a + t.qty, 0n);
    const resting = req.tif === "GTC" ? req.qty - taken : 0n;
    if (req.side === "buy") {
      const p = this.#cfg.feeParams;
      const cost =
        takes.reduce(
          (a, t) =>
            a + notionalMicro(t.priceMicro, t.qty) + feeMicro(p, t.qty, t.priceMicro, "taker"),
          0n,
        ) +
        notionalMicro(req.limitPriceMicro, resting) +
        feeMicro(p, resting, req.limitPriceMicro, "maker");
      if (cost > this.#cash - this.#reservedCash()) return reject("insufficient_funds");
    } else {
      const free =
        (this.#positions.get(req.contractId) ?? 0n) - this.#reservedPosition(req.contractId);
      if (req.qty > free) return reject("insufficient_position");
    }
    this.#orders.push(o);
    const twice = f?.kind === "duplicate_ack";
    this.#emit({ type: "ack", order: o });
    if (twice) this.#emit({ type: "ack", order: o });
    if (req.side === "buy") book.asks = left;
    else book.bids = left;
    for (const t of takes) {
      const fill = this.#fill(o, t.priceMicro, t.qty, "taker");
      if (twice) this.#emit({ type: "fill", fill });
    }
    if (o.filledQty < o.qty && req.tif === "IOC") o.status = "cancelled";
    return { order: { ...o }, duplicate: false };
  }

  #cancel(clientOrderId: string, lateFillQty: bigint): CancelOutcome {
    const matches = this.#orders.filter((o) => o.clientOrderId === clientOrderId);
    const last = matches.at(-1);
    if (!last) return { status: "not_found", order: null };
    const open = matches.filter((o) => o.status === "open");
    const first = open.at(0);
    if (!first) return { status: "already_closed", order: { ...last } };
    const before: VenueOrder = { ...first, status: "cancelled" };
    for (const o of open) {
      const late = this.#fundable(o, minBig(lateFillQty, o.qty - o.filledQty));
      if (late > 0n) this.#fill(o, o.limitPriceMicro, late, "maker");
      const s: VenueOrderStatus = o.status;
      if (s === "open") o.status = "cancelled";
    }
    return { status: "cancelled", order: before };
  }

  #matchResting(contractId: string): void {
    const book = this.#books.get(contractId);
    if (!book) return;
    for (const o of this.#orders) {
      if (o.status !== "open" || o.contractId !== contractId) continue;
      const left: Level[] = [];
      for (const l of o.side === "buy" ? book.asks : book.bids) {
        const s: VenueOrderStatus = o.status;
        const crosses =
          o.side === "buy" ? l.priceMicro <= o.limitPriceMicro : l.priceMicro >= o.limitPriceMicro;
        const want = s === "open" && crosses ? minBig(o.qty - o.filledQty, l.qty) : 0n;
        const take = this.#fundable(o, want);
        if (take > 0n) this.#fill(o, o.limitPriceMicro, take, "maker");
        // A resting buy the account can no longer pay for is cancelled, not filled into a negative balance.
        if (take < want) o.status = "cancelled";
        if (l.qty - take > 0n) left.push(level(l.priceMicro, l.qty - take));
      }
      if (o.side === "buy") book.asks = left;
      else book.bids = left;
    }
  }
}

/**
 * The only way this module makes a venue: an in-memory simulator, returned
 * as a frozen object whose methods are closures over it.
 * @param cfg the venue's id, clock, fee parameters and starting balances
 */
export function createSimulatedVenue(cfg: SimVenueConfig): SimulatedVenue {
  const core = new SimCore(cfg);
  const venue: SimulatedVenue = Object.freeze({
    mode: "simulation" as const,
    venueId: core.venueId,
    uniqueClientOrderIds: core.uniqueClientOrderIds,
    feeParams: core.feeParams,
    getQuote: (contractId: string) => core.getQuote(contractId),
    submitOrder: (req: OrderRequest) => core.submitOrder(req),
    withdrawOrder: (clientOrderId: string) => core.withdrawOrder(clientOrderId),
    findOrders: (clientOrderId: string) => core.findOrders(clientOrderId),
    listOpenOrders: () => core.listOpenOrders(),
    listEvents: (afterSeq: number) => core.listEvents(afterSeq),
    getBalances: () => core.getBalances(),
    setBook: (contractId: string, bids: readonly Level[], asks: readonly Level[]) => {
      core.setBook(contractId, bids, asks);
    },
    inject: (...faults: readonly Fault[]) => {
      core.inject(...faults);
    },
    clearFaults: () => {
      core.clearFaults();
    },
    holdNext: (op: SimOp) => core.holdNext(op),
    landDelayed: () => {
      core.landDelayed();
    },
    truth: () => core.truth(),
  });
  registry.add(venue);
  return venue;
}
