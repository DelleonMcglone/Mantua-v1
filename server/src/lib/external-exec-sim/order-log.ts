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

/** What the caller asks the executor to place. The key is the idempotency key. */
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
  /** The order will not be sent (again): it expired or the stop is on. */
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
 * An in-memory log.
 * @param seed events to start from (a copy is taken)
 */
export function memoryLog(seed: readonly ExecEvent[] = []): ExecLogStore {
  const events: ExecEvent[] = [...seed];
  return {
    append: (e) => {
      events.push(e);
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

/**
 * Apply one event to a state, in place.
 * @param s the state so far
 * @param e the next event of the log
 */
export function apply(s: ExecState, e: ExecEvent): void {
  switch (e.type) {
    case "baseline":
      s.baselines.set(e.venueId, { cashMicro: e.cashMicro, positions: e.positions });
      s.cursors.set(e.venueId, e.cursor);
      return;
    case "intent":
      s.orders.set(e.key, {
        key: e.key,
        intent: e.intent,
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
      });
      return;
    case "blocked":
      s.blocked.push({ key: e.key, reason: e.reason, at: e.at });
      return;
    case "cursor":
      s.cursors.set(e.venueId, e.seq);
      return;
    case "stop":
      s.stopped ??= { reason: e.reason, at: e.at };
      return;
    case "fill": {
      const ids = s.fillIds.get(e.venueId) ?? new Set<string>();
      s.fillIds.set(e.venueId, ids);
      if (ids.has(e.fill.fillId)) return;
      ids.add(e.fill.fillId);
      s.fills.set(e.venueId, [...(s.fills.get(e.venueId) ?? []), e.fill]);
      const o = e.key === null ? undefined : s.orders.get(e.key);
      if (o) {
        o.fills.push(e.fill);
        o.filledQty += e.fill.qty;
      }
      return;
    }
    default:
      break;
  }
  const o = s.orders.get(e.key);
  if (!o) return;
  switch (e.type) {
    case "attempt":
      o.attempts = e.attempt;
      o.status = "unknown";
      o.confirmed = false;
      return;
    case "not_sent":
      o.status = "not_placed";
      return;
    case "timed_out":
      o.status = "unknown";
      return;
    case "absent":
      o.status = "not_placed";
      o.confirmed = true;
      return;
    case "abandoned":
      o.abandoned = e.reason;
      return;
    case "acked":
      o.venueOrderId = e.venueOrderId;
      o.status = "open";
      return;
    case "venue_state":
      o.status = e.status;
      o.venueFilledQty = e.venueFilledQty;
      o.rejectReason = e.rejectReason;
      o.confirmed = e.confirmed && e.status !== "open";
      return;
    case "cancel_requested":
      o.cancelRequested = true;
      return;
  }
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
