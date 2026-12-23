/**
 * EXEC-05 — durable order state as an append-only event log.
 *
 * Every fact the executor learns or decides is one event, appended before
 * the executor acts on it (an attempt is logged before the venue is
 * called). The executor's state is exactly `fold(events)`: after a crash
 * the state is rebuilt from the log, and an attempt with no recorded
 * outcome is an order whose fate is unknown until the venue is asked.
 *
 * The store is an interface; the only implementation here is in memory.
 * SIMULATION ONLY: nothing is written to disk or a database.
 */

import type { Micro, Side, Tif, VenueFill, VenueOrderStatus } from "./types.ts";

/**
 * What the caller asks the executor to place. The key is the idempotency key.
 * The executor takes a frozen copy on every call (`snapshotIntent`): changing
 * the caller's object afterwards changes nothing.
 */
export interface OrderIntent {
  readonly key: string;
  readonly venueId: string;
  readonly contractId: string;
  readonly side: Side;
  readonly qty: bigint;
  readonly limitPriceMicro: Micro;
  readonly tif: Tif;
  /** Not submitted at or after this time (the quote's expiry). */
  readonly validUntil: number;
  /** Must be exactly true; the executor does not decide eligibility. */
  readonly userEligible?: boolean | null | undefined;
}

/**
 * A frozen copy of an intent, or null when a field is missing or of the wrong
 * type (a quantity that is not a bigint, a time that is not a finite number).
 *
 * Each property is read exactly once into a local, the local is checked to
 * be a primitive of the exact type, and the copy is built from the locals
 * only. An object that answers differently on a second read (a proxy, an
 * accessor) or that would coerce to another value later therefore cannot
 * get past the check: nothing but checked primitives is stored.
 * `userEligible` is stored as `true`, `false`, `null` or `undefined`; any
 * other value is stored as `false` (the executor accepts only exactly `true`).
 * @param x what the caller passed
 */
export function snapshotIntent(x: unknown): OrderIntent | null {
  if (typeof x !== "object" || x === null) return null;
  const i = x as Partial<Record<keyof OrderIntent, unknown>>;
  let key: unknown;
  let venueId: unknown;
  let contractId: unknown;
  let side: unknown;
  let qty: unknown;
  let limitPriceMicro: unknown;
  let tif: unknown;
  let validUntil: unknown;
  let flag: unknown;
  try {
    key = i.key;
    venueId = i.venueId;
    contractId = i.contractId;
    side = i.side;
    qty = i.qty;
    limitPriceMicro = i.limitPriceMicro;
    tif = i.tif;
    validUntil = i.validUntil;
    flag = i.userEligible;
  } catch {
    // A property that throws when read is not an order.
    return null;
  }
  if (typeof key !== "string" || key === "") return null;
  if (typeof venueId !== "string" || typeof contractId !== "string") return null;
  if (side !== "buy" && side !== "sell") return null;
  if (tif !== "IOC" && tif !== "GTC") return null;
  if (typeof qty !== "bigint" || typeof limitPriceMicro !== "bigint") return null;
  if (typeof validUntil !== "number" || !Number.isFinite(validUntil)) return null;
  const userEligible: OrderIntent["userEligible"] =
    flag === true ? true : flag === null ? null : flag === undefined ? undefined : false;
  return Object.freeze({
    key,
    venueId,
    contractId,
    side,
    qty,
    limitPriceMicro,
    tif,
    validUntil,
    userEligible,
  });
}

/** The intent of a logged event, checked and copied; a log that holds an invalid one is refused. */
function loggedIntent(e: { readonly key: string; readonly intent: OrderIntent }): OrderIntent {
  const i = snapshotIntent(e.intent);
  if (i?.key !== e.key)
    throw new Error("order log: an intent event holds an invalid intent; the log is refused");
  return i;
}

/**
 * A frozen copy of an event that shares nothing mutable with the original:
 * the intent is checked and copied, a fill and baseline positions are copied.
 * @throws when an intent event holds an invalid intent
 */
export function copyEvent(e: ExecEvent): ExecEvent {
  switch (e.type) {
    case "intent":
      return Object.freeze({ ...e, intent: loggedIntent(e) });
    case "fill":
      return Object.freeze({ ...e, fill: Object.freeze({ ...e.fill }) });
    case "baseline":
      return Object.freeze({ ...e, positions: Object.freeze({ ...e.positions }) });
    default:
      return Object.freeze({ ...e });
  }
}

export type ExecEvent =
  | {
      readonly type: "baseline";
      readonly venueId: string;
      readonly cashMicro: Micro;
      readonly positions: Readonly<Record<string, bigint>>;
      readonly cursor: number;
      readonly at: number;
    }
  | {
      readonly type: "intent";
      readonly key: string;
      readonly intent: OrderIntent;
      readonly at: number;
    }
  | { readonly type: "blocked"; readonly key: string; readonly reason: string; readonly at: number }
  | {
      readonly type: "attempt";
      readonly key: string;
      readonly attempt: number;
      readonly at: number;
    }
  /** The venue was not reached: the attempt placed nothing. */
  | { readonly type: "not_sent"; readonly key: string; readonly at: number }
  /** No answer: the attempt may or may not have placed an order. */
  | { readonly type: "timed_out"; readonly key: string; readonly at: number }
  /** The venue was asked and holds no order under the key. */
  | { readonly type: "absent"; readonly key: string; readonly at: number }
  /**
   * The order will not be sent (again): it expired, the stop is on, a cancel
   * was asked before it was placed, the venue holds a different order under
   * its key, or its fate is unknown on a venue without unique client ids.
   */
  | {
      readonly type: "abandoned";
      readonly key: string;
      readonly reason: string;
      readonly at: number;
    }
  | {
      readonly type: "acked";
      readonly key: string;
      readonly venueOrderId: string;
      readonly at: number;
    }
  | {
      readonly type: "venue_state";
      readonly key: string;
      readonly status: VenueOrderStatus;
      readonly venueFilledQty: bigint;
      readonly rejectReason: string | null;
      /** True when read back from the venue by a look-up, not taken from a submit or cancel answer. */
      readonly confirmed: boolean;
      readonly at: number;
    }
  | { readonly type: "cancel_requested"; readonly key: string; readonly at: number }
  /** A fill from the venue's feed. `key` is null when no local order matches it. */
  | {
      readonly type: "fill";
      readonly venueId: string;
      readonly key: string | null;
      readonly fill: VenueFill;
      readonly at: number;
    }
  | { readonly type: "cursor"; readonly venueId: string; readonly seq: number; readonly at: number }
  | { readonly type: "stop"; readonly reason: string; readonly at: number };

export interface ExecLogStore {
  /** Append one event. Events are never changed or removed. */
  append(e: ExecEvent): void;
  /** Every event, oldest first. */
  readAll(): readonly ExecEvent[];
}

/**
 * An in-memory log. It keeps a frozen deep copy of every event, seeded or
 * appended (`copyEvent`), so a caller that keeps a reference to an event, an
 * intent or a fill cannot rewrite the log.
 * @param seed events to start from (each is copied)
 * @throws when an intent event, seeded or appended, holds an invalid intent
 */
export function memoryLog(seed: readonly ExecEvent[] = []): ExecLogStore {
  const events: ExecEvent[] = seed.map(copyEvent);
  return {
    append: (e) => {
      events.push(copyEvent(e));
    },
    readAll: () => [...events],
  };
}

/**
 *  - `pending`: recorded, nothing sent yet;
 *  - `unknown`: an attempt has no known outcome (in flight, timed out, or the process stopped);
 *  - `not_placed`: the venue holds no order under the key;
 *  - `open`, `filled`, `cancelled`, `rejected`: the venue's own status.
 */
export type LocalStatus = "pending" | "unknown" | "not_placed" | VenueOrderStatus;

export interface LocalOrder {
  readonly key: string;
  readonly intent: OrderIntent;
  status: LocalStatus;
  attempts: number;
  venueOrderId: string | null;
  /** Filled quantity as the venue's order record last said. */
  venueFilledQty: bigint;
  /** Filled quantity from recorded fills (the ledger of record). */
  filledQty: bigint;
  fills: VenueFill[];
  rejectReason: string | null;
  cancelRequested: boolean;
  /** The current status was read back from the venue and is final. */
  confirmed: boolean;
  /** Will not be sent again. */
  abandoned: string | null;
  /** An attempt was logged and its outcome has not been (in flight, or the process stopped). */
  attemptOpen: boolean;
  /**
   * An attempt timed out and no order has been found since: the request may
   * still land at the venue, whatever a look-up said in between.
   */
  inDoubt: boolean;
}

export interface ExecState {
  orders: Map<string, LocalOrder>;
  baselines: Map<string, { cashMicro: Micro; positions: Readonly<Record<string, bigint>> }>;
  cursors: Map<string, number>;
  /** Fill ids recorded, by venue: a fill is applied once however often it is delivered. */
  fillIds: Map<string, Set<string>>;
  /** Every recorded fill by venue, matched to an order or not. */
  fills: Map<string, VenueFill[]>;
  blocked: { key: string; reason: string; at: number }[];
  stopped: { reason: string; at: number } | null;
}

export const emptyState = (): ExecState => ({
  orders: new Map(),
  baselines: new Map(),
  cursors: new Map(),
  fillIds: new Map(),
  fills: new Map(),
  blocked: [],
  stopped: null,
});

const TERMINAL: readonly LocalStatus[] = ["filled", "cancelled", "rejected"];
export const isTerminal = (s: LocalStatus): boolean => TERMINAL.includes(s);
/** An order that is, or may be, live at the venue. */
export const isWorking = (s: LocalStatus): boolean =>
  s === "pending" || s === "unknown" || s === "open";
/** A status the venue gave for an order it holds. */
export const isVenueStatus = (s: LocalStatus): boolean => s === "open" || isTerminal(s);
/** An order whose request may still arrive at the venue although the venue did not hold it when asked. */
export const mayStillLand = (o: LocalOrder): boolean =>
  o.status === "not_placed" && (o.inDoubt || o.attemptOpen);
/**
 * An order that is, or may yet be, live at the venue: what the open-order
 * limits count. A recorded order that was abandoned before any attempt is not.
 */
export const maybeLive = (o: LocalOrder): boolean =>
  o.status === "open" ||
  o.status === "unknown" ||
  (o.status === "pending" && o.abandoned === null) ||
  mayStillLand(o);
/**
 * A finished order whose filled quantity the venue's record states exactly:
 * read back by a look-up, or finished in the venue's own answer to the
 * submit. A cancel answer is neither: it can hide a fill made just before.
 */
export const isSettled = (o: LocalOrder): boolean =>
  isTerminal(o.status) && (o.confirmed || !o.cancelRequested);

/**
 * Apply one event to a state, in place.
 * @param s the state so far
 * @param e the next event of the log
 * @throws when an intent event holds an invalid intent (the log is refused, not repaired)
 */
export function apply(s: ExecState, e: ExecEvent): void {
  switch (e.type) {
    case "baseline":
      s.baselines.set(e.venueId, {
        cashMicro: e.cashMicro,
        positions: Object.freeze({ ...e.positions }),
      });
      s.cursors.set(e.venueId, e.cursor);
      return;
    case "intent":
      s.orders.set(e.key, {
        key: e.key,
        // Checked and copied again here: the state never holds an object the log's writer can still change.
        intent: loggedIntent(e),
        status: "pending",
        attempts: 0,
        venueOrderId: null,
        venueFilledQty: 0n,
        filledQty: 0n,
        fills: [],
        rejectReason: null,
        cancelRequested: false,
        confirmed: false,
        abandoned: null,
        attemptOpen: false,
        inDoubt: false,
      });
      return;
    case "blocked":
      s.blocked.push({ key: e.key, reason: e.reason, at: e.at });
      return;
    case "cursor":
      // The feed position never moves backwards.
      s.cursors.set(e.venueId, Math.max(s.cursors.get(e.venueId) ?? 0, e.seq));
      return;
    case "stop":
      s.stopped ??= { reason: e.reason, at: e.at };
      return;
    case "fill": {
      const fill = Object.freeze({ ...e.fill });
      const ids = s.fillIds.get(e.venueId) ?? new Set<string>();
      s.fillIds.set(e.venueId, ids);
      if (ids.has(fill.fillId)) return;
      ids.add(fill.fillId);
      s.fills.set(e.venueId, [...(s.fills.get(e.venueId) ?? []), fill]);
      const o = e.key === null ? undefined : s.orders.get(e.key);
      if (o) {
        o.fills.push(fill);
        o.filledQty += fill.qty;
      }
      return;
    }
    default:
      break;
  }
  const o = s.orders.get(e.key);
  if (!o) return;
  // What the venue said about an order it holds is never replaced by "not sent", "timed out" or "absent".
  const atVenue = isVenueStatus(o.status);
  switch (e.type) {
    case "attempt":
      o.attempts = e.attempt;
      o.status = "unknown";
      o.confirmed = false;
      o.attemptOpen = true;
      return;
    case "not_sent":
      o.attemptOpen = false;
      if (!atVenue) o.status = "not_placed";
      return;
    case "timed_out":
      o.attemptOpen = false;
      if (atVenue) return;
      o.status = "unknown";
      o.inDoubt = true;
      return;
    case "absent":
      if (atVenue) return;
      o.status = "not_placed";
      o.confirmed = true;
      return;
    case "abandoned":
      o.abandoned = e.reason;
      return;
    case "acked":
      o.venueOrderId = e.venueOrderId;
      o.attemptOpen = false;
      o.inDoubt = false;
      if (!atVenue) {
        o.status = "open";
        o.confirmed = false;
      }
      return;
    case "venue_state":
      o.status = e.status;
      o.venueFilledQty = e.venueFilledQty;
      o.rejectReason = e.rejectReason;
      o.confirmed = e.confirmed && e.status !== "open";
      o.attemptOpen = false;
      o.inDoubt = false;
      return;
    case "cancel_requested":
      o.cancelRequested = true;
      return;
  }
}

/**
 * A copy of a state that shares nothing mutable with it: changing the copy
 * changes neither the state nor the log.
 * @param s the state to copy
 */
export function cloneState(s: ExecState): ExecState {
  return {
    orders: new Map([...s.orders].map(([k, o]) => [k, { ...o, fills: [...o.fills] }])),
    baselines: new Map(
      [...s.baselines].map(([k, b]) => [
        k,
        { cashMicro: b.cashMicro, positions: Object.freeze({ ...b.positions }) },
      ]),
    ),
    cursors: new Map(s.cursors),
    fillIds: new Map([...s.fillIds].map(([k, ids]) => [k, new Set(ids)])),
    fills: new Map([...s.fills].map(([k, fs]) => [k, [...fs]])),
    blocked: s.blocked.map((b) => ({ ...b })),
    stopped: s.stopped ? { ...s.stopped } : null,
  };
}

/**
 * Rebuild the state from a log.
 * @param events the whole log, oldest first
 */
export function fold(events: readonly ExecEvent[]): ExecState {
  const s = emptyState();
  for (const e of events) apply(s, e);
  return s;
}
