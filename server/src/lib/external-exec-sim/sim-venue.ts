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
 *  - `pass`             this call is served normally (to position later faults).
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
const sorted = (ls: readonly Level[], dir: "asc" | "desc"): Level[] =>
  ls
    .filter((l) => l.qty > 0n)
    .sort((a, b) =>
      a.priceMicro === b.priceMicro
        ? 0
        : (a.priceMicro < b.priceMicro ? -1 : 1) * (dir === "asc" ? 1 : -1),
    );

export class SimulatedVenue implements VenueExecutionAdapter {
  readonly mode = "simulation" as const;
  readonly venueId: string;
  readonly #cfg: SimVenueConfig;
  readonly #books = new Map<string, Book>();
  readonly #orders: Order[] = [];
  readonly #fills: VenueFill[] = [];
  readonly #events: VenueEvent[] = [];
  readonly #faults = new Map<SimOp, Fault[]>();
  readonly #holds = new Map<SimOp, Promise<void>[]>();
  readonly #positions = new Map<string, bigint>();
  #cash: Micro;
  #seq = 0;
  #orderN = 0;
  #fillN = 0;

  constructor(cfg: SimVenueConfig) {
    this.#cfg = cfg;
    this.venueId = cfg.venueId;
    this.#cash = cfg.startingCashMicro;
    for (const [k, v] of Object.entries(cfg.startingPositions ?? {})) this.#positions.set(k, v);
    registry.add(this);
  }

  // ── test controls (not part of the adapter interface) ──────────────────

  /** Replace a contract's book; resting orders the new book crosses fill at their limit. */
  setBook(contractId: string, bids: readonly Level[], asks: readonly Level[]): void {
    const old = this.#books.get(contractId);
    this.#books.set(contractId, {
      bids: sorted(bids, "desc"),
      asks: sorted(asks, "asc"),
      prev: old ? { bids: old.bids, asks: old.asks } : null,
    });
    this.#matchResting(contractId);
  }

  /** Script faults: each is used by the next call of its operation, in order. */
  inject(...faults: readonly Fault[]): void {
    for (const f of faults) this.#faults.set(f.op, [...(this.#faults.get(f.op) ?? []), f]);
  }

  clearFaults(): void {
    this.#faults.clear();
  }

  /**
   * Hold the answer to the next call of an operation (a submit or cancel is
   * processed first, then waits; a read waits before reading).
   * @returns the function that releases it
   */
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
      bids: shown ? [...shown.bids] : [],
      asks: shown ? [...shown.asks] : [],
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
    const ack = this.#place(req, f);
    await this.#held("submit");
    if (f?.kind === "timeout") return timeout("submit");
    return ok(ack);
  }

  async cancelOrder(clientOrderId: string): Promise<VenueResult<CancelOutcome>> {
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

  #next(op: SimOp): Fault | undefined {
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

  #positionRecord(): Record<string, bigint> {
    const out: Record<string, bigint> = {};
    for (const k of [...this.#positions.keys()].sort()) {
      const v = this.#positions.get(k) ?? 0n;
      if (v !== 0n) out[k] = v;
    }
    return out;
  }

  #reservedPositionRecord(): Record<string, bigint> {
    const out: Record<string, bigint> = {};
    for (const k of [...this.#positions.keys()].sort()) {
      const v = this.#reservedPosition(k);
      if (v !== 0n) out[k] = v;
    }
    return out;
  }

  #reservedCash(): Micro {
    return this.#orders
      .filter((o) => o.status === "open" && o.side === "buy")
      .reduce((a, o) => a + notionalMicro(o.limitPriceMicro, o.qty - o.filledQty), 0n);
  }

  #reservedPosition(contractId: string): bigint {
    return this.#orders
      .filter((o) => o.status === "open" && o.side === "sell" && o.contractId === contractId)
      .reduce((a, o) => a + (o.qty - o.filledQty), 0n);
  }

  #emit(e: { type: "ack"; order: Order } | { type: "fill"; fill: VenueFill }): void {
    this.#seq += 1;
    this.#events.push(
      e.type === "fill"
        ? { seq: this.#seq, type: "fill", fill: e.fill }
        : {
            seq: this.#seq,
            type: "ack",
            venueOrderId: e.order.venueOrderId,
            clientOrderId: e.order.clientOrderId,
            at: e.order.acceptedAt,
          },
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
    const fill: VenueFill = {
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
    };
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
      if (take > 0n) takes.push({ priceMicro: l.priceMicro, qty: take });
      if (l.qty - take > 0n) left.push({ priceMicro: l.priceMicro, qty: l.qty - take });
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
      const late = minBig(lateFillQty, o.qty - o.filledQty);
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
      const levels = o.side === "buy" ? book.asks : book.bids;
      const { takes, left } = this.#walk(levels, o.side, o.limitPriceMicro, o.qty - o.filledQty);
      if (o.side === "buy") book.asks = left;
      else book.bids = left;
      for (const t of takes) this.#fill(o, o.limitPriceMicro, t.qty, "maker");
    }
  }
}

/**
 * The only way this module makes a venue: an in-memory simulator.
 * @param cfg the venue's id, clock, fee parameters and starting balances
 */
export function createSimulatedVenue(cfg: SimVenueConfig): SimulatedVenue {
  return new SimulatedVenue(cfg);
}
