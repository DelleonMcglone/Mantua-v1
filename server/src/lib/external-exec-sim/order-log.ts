/**
 * EXEC-05 — durable order state as an append-only event log.
 *
 * Every fact the executor learns or decides is one event, appended before
 * the executor acts on it (an attempt is logged before the venue is
 * called). The executor's state is exactly `fold(events)`: after a crash
 * the state is rebuilt from the log, and an attempt with no recorded
 * outcome is an order whose fate is unknown until the venue is asked.
 *
 * The store is an interface (`ExecLogStore`). `memoryLog` below keeps the
 * events in memory; `order-log-db.ts` keeps them in the simulated order log
 * table. Only the operator's simulated routing makes the second one
 * (`preview/routing.ts`). SIMULATION ONLY: every event, wherever it is kept,
 * is about a simulated order.
 */

import type { Clock, Micro, Side, Tif, VenueFill, VenueOrderStatus } from "./types.ts";
import { MAX_QTY, PRICE_SCALE } from "./units.ts";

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
  /** A field counts only when it is the object's own: an inherited one reads as missing. */
  const own = (k: keyof OrderIntent): unknown => (Object.hasOwn(i, k) ? i[k] : undefined);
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
    key = own("key");
    venueId = own("venueId");
    contractId = own("contractId");
    side = own("side");
    qty = own("qty");
    limitPriceMicro = own("limitPriceMicro");
    tif = own("tif");
    validUntil = own("validUntil");
    flag = own("userEligible");
  } catch {
    // A property that throws when read is not an order.
    return null;
  }
  if (!isKey(key)) return null;
  if (typeof venueId !== "string" || venueId === "") return null;
  if (typeof contractId !== "string" || contractId === "") return null;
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
    validUntil: validUntil + 0,
    userEligible,
  });
}

/**
 * The longest idempotency key. A database index holds the key: it refuses an
 * entry above about 2,700 bytes, and 200 characters are 800 at most.
 */
const MAX_KEY = 200;
/** NUL and half a surrogate pair: text that a database does not take as it is. */
export const ODD_TEXT = /[\0\ud800-\udfff]/u;
const isKey = (x: unknown): x is string =>
  typeof x === "string" && x !== "" && x.length <= MAX_KEY && !ODD_TEXT.test(x);

/** Whether a value is a time the log can hold: a finite number of unix ms, not negative. */
export const isLogTime = (x: unknown): x is number =>
  typeof x === "number" && Number.isFinite(x) && x >= 0;

/** Checks one field: returns the value to store (a primitive, or a frozen copy), or throws. */
type Rule<T> = (x: unknown) => T;
/** One rule for every field of a type, no more and no fewer. */
type Rules<T> = { readonly [F in keyof T]-?: Rule<T[F]> };

const refuse = (what: string): never => {
  throw new Error(`order log: ${what}; the log is refused`);
};
const rule =
  <T>(ok: (x: unknown) => x is T, what: string): Rule<T> =>
  (x) =>
    ok(x) ? x : refuse(`a field is not ${what}`);

const text = rule((x): x is string => typeof x === "string", "text");
/** What an operator writes: one to `max` characters, not blank, on one line. */
const note = (max: number): Rule<string> =>
  rule(
    (x): x is string =>
      typeof x === "string" &&
      x.length <= max &&
      x.trim() !== "" &&
      !/[\p{C}\p{Zl}\p{Zp}]/u.test(x),
    `one line of text, at most ${String(max)} characters`,
  );
const id = rule((x): x is string => typeof x === "string" && x !== "", "an id");
const keyed = rule(isKey, `a key of 1 to ${String(MAX_KEY)} characters`);
const flag = rule((x): x is boolean => typeof x === "boolean", "true or false");
/** A checked number, with -0 stored as 0: a database keeps no such difference, and nor does the log. */
const plain =
  (r: Rule<number>): Rule<number> =>
  (x) =>
    r(x) + 0;
const time = plain(rule(isLogTime, "a time"));
const count = plain(
  rule(
    (x): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0,
    "a whole number, zero or more",
  ),
);
const positive = rule(
  (x): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 1,
  "a whole number, one or more",
);
const whole = rule((x): x is bigint => typeof x === "bigint" && x >= 0n, "a bigint, zero or more");
const qty = rule((x): x is bigint => typeof x === "bigint" && x > 0n && x <= MAX_QTY, "a quantity");
const upToQty = rule(
  (x): x is bigint => typeof x === "bigint" && x >= 0n && x <= MAX_QTY,
  "a quantity, zero or more",
);
const price = rule(
  (x): x is Micro => typeof x === "bigint" && x > 0n && x < PRICE_SCALE,
  "a price between zero and one dollar",
);
const oneOf = <const T extends string>(...xs: readonly T[]): Rule<T> =>
  rule((x): x is T => (xs as readonly unknown[]).includes(x), xs.join(", "));
const orNull =
  <T>(r: Rule<T>): Rule<T | null> =>
  (x) =>
    x === null ? null : r(x);

/**
 * A frozen copy of a record built from its rules: each field is read once
 * and must be the record's own, and a field without a rule is refused.
 */
function checked<T extends object>(what: string, x: unknown, rules: Rules<T>): T {
  if (typeof x !== "object" || x === null) return refuse(`${what} is not a record`);
  for (const k of Reflect.ownKeys(x))
    if (typeof k !== "string" || !Object.hasOwn(rules, k))
      refuse(`${what} has an unknown field ${String(k)}`);
  const out = (Object.keys(rules) as (keyof T & string)[]).map((k) => {
    if (!Object.hasOwn(x, k)) refuse(`${what} has no ${k}`);
    try {
      return [k, rules[k]((x as Record<string, unknown>)[k])] as const;
    } catch (e) {
      return refuse(`${what}, ${k}: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  return Object.freeze(Object.fromEntries(out)) as T;
}

const FILL: Rules<VenueFill> = {
  fillId: id,
  venueOrderId: id,
  clientOrderId: text,
  contractId: id,
  side: oneOf("buy", "sell"),
  qty,
  priceMicro: price,
  feeMicro: whole,
  liquidity: oneOf("taker", "maker"),
  at: time,
};

/** A fill as the log stores it: checked and copied. @throws when a field is missing or malformed */
export const copyFill = (x: unknown): VenueFill => checked("a fill", x, FILL);

/** Contracts held by contract id, copied. A map or a date has no holdings of its own to read: refused. */
const holdings: Rule<Readonly<Record<string, bigint>>> = (x) => {
  const proto: unknown = typeof x === "object" && x !== null ? Object.getPrototypeOf(x) : undefined;
  if (typeof x !== "object" || x === null || (proto !== Object.prototype && proto !== null))
    return refuse("not holdings");
  return Object.freeze(
    Object.fromEntries(
      Reflect.ownKeys(x).map((k) => [id(k), whole((x as Record<string | symbol, unknown>)[k])]),
    ),
  );
};

const INTENT_FIELDS: Readonly<Record<keyof OrderIntent, true>> = {
  key: true,
  venueId: true,
  contractId: true,
  side: true,
  qty: true,
  limitPriceMicro: true,
  tif: true,
  validUntil: true,
  userEligible: true,
};

/** The intent of a logged event, checked and copied. Only an order that passed the checks is ever logged. */
const loggedIntent: Rule<OrderIntent> = (x) => {
  const i = snapshotIntent(x);
  if (
    i === null ||
    i.qty <= 0n ||
    i.qty > MAX_QTY ||
    i.limitPriceMicro <= 0n ||
    i.limitPriceMicro >= PRICE_SCALE ||
    Reflect.ownKeys(x as object).some((k) => !Object.hasOwn(INTENT_FIELDS, k)) ||
    Object.keys(INTENT_FIELDS).some((k) => !Object.hasOwn(x as object, k))
  )
    return refuse("an intent event holds an invalid intent");
  return i;
};

/** The longest reason and operator name a write-off can carry. */
const MAX_REASON = 500;
const MAX_OPERATOR = 100;

/**
 * The reason and operator of a write-off, checked by the rules its event is
 * held to; null when either is missing, blank, too long or not one line.
 */
export function writeOffWords(
  reason: unknown,
  operator: unknown,
): { reason: string; operator: string } | null {
  try {
    return { reason: note(MAX_REASON)(reason), operator: note(MAX_OPERATOR)(operator) };
  } catch {
    return null;
  }
}

/**
 * The rules of every event kind. The type demands an entry for each kind and
 * a rule for each field of it: a new kind or field does not compile without one.
 */
const EVENTS: {
  readonly [K in ExecEvent["type"]]: Rules<Extract<ExecEvent, { readonly type: K }>>;
} = {
  baseline: {
    type: oneOf("baseline"),
    venueId: id,
    cashMicro: whole,
    positions: holdings,
    cursor: count,
    at: time,
  },
  intent: { type: oneOf("intent"), key: keyed, intent: loggedIntent, at: time },
  // A refused call may have had no usable key: it is logged under the text it gave, or "".
  blocked: { type: oneOf("blocked"), key: text, reason: text, at: time },
  attempt: {
    type: oneOf("attempt"),
    key: keyed,
    attempt: positive,
    windowMs: positive,
    at: time,
  },
  not_sent: { type: oneOf("not_sent"), key: keyed, at: time },
  timed_out: { type: oneOf("timed_out"), key: keyed, at: time },
  absent: { type: oneOf("absent"), key: keyed, at: time },
  abandoned: { type: oneOf("abandoned"), key: keyed, reason: text, at: time },
  acked: { type: oneOf("acked"), key: keyed, venueOrderId: id, at: time },
  venue_state: {
    type: oneOf("venue_state"),
    key: keyed,
    status: oneOf("open", "filled", "cancelled", "rejected"),
    venueFilledQty: whole,
    rejectReason: orNull(text),
    confirmed: flag,
    at: time,
  },
  cancel_requested: { type: oneOf("cancel_requested"), key: keyed, at: time },
  fill: {
    type: oneOf("fill"),
    venueId: id,
    key: orNull(keyed),
    fill: copyFill,
    at: time,
  },
  cursor: { type: oneOf("cursor"), venueId: id, seq: count, at: time },
  stop: { type: oneOf("stop"), reason: text, at: time },
  written_off: {
    type: oneOf("written_off"),
    key: keyed,
    reason: note(MAX_REASON),
    operator: note(MAX_OPERATOR),
    unreadQty: upToQty,
    at: time,
  },
};

/**
 * A frozen copy of an event that shares nothing with the original. Every
 * field of every kind is read once and checked, so what is stored is a
 * primitive of the right type or a frozen copy made of such primitives.
 * @throws when the kind is unknown, or a field is missing, malformed or not one of the kind's
 */
export function copyEvent(e: ExecEvent): ExecEvent {
  const type: unknown = (e as { type?: unknown } | null | undefined)?.type;
  if (typeof type !== "string" || !Object.hasOwn(EVENTS, type))
    return refuse(`an event of unknown kind ${typeof type === "string" ? type : typeof type}`);
  const copy = checked<ExecEvent>(`a ${type} event`, e, EVENTS[type as ExecEvent["type"]]);
  if (copy.type === "intent" && copy.intent.key !== copy.key)
    refuse("an intent event holds an invalid intent (its key is not the event's)");
  return copy;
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
      /** The landing window of the executor that sends it (`executor.ts`). */
      readonly windowMs: number;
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
  | { readonly type: "stop"; readonly reason: string; readonly at: number }
  /**
   * An operator gave an order up (EX-L). With `unreadQty` 0: a request that
   * may still land no longer counts against the limits, and is owed a cancel
   * if it does land. With more: that many contracts the venue says a finished
   * buy filled, and whose fill records cannot be read, are accepted as bought
   * at the worst case at this time.
   */
  | {
      readonly type: "written_off";
      readonly key: string;
      readonly reason: string;
      readonly operator: string;
      readonly unreadQty: bigint;
      readonly at: number;
    };

/**
 * The event was not written, and never will be, because the log already holds
 * another writer's event in its place. What this writer knows is out of date:
 * it must be started again from the log.
 */
export class LogConflict extends Error {
  override readonly name = "LogConflict";
}

/**
 * The log did not take an event, or could not be asked whether it holds one:
 * a fault of the log, never of a venue. The executor's calls throw it.
 */
export class LogFailure extends Error {
  override readonly name = "LogFailure";
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : "the order log failed", { cause });
  }
}

/** The event of an emergency stop. */
export type StopEvent = Extract<ExecEvent, { type: "stop" }>;

/**
 * An append-only log with any number of writers, of which one at a time can
 * write. A writer says how many events it has seen; an event is added only if
 * the log holds exactly those. So whatever was decided from the events seen
 * (that a key is new, that a limit has room) still holds when the event is
 * written, or the event is not written. A stop is the one exception: it is
 * right whatever came before it, so it is added at whatever place is next and
 * never loses that place to a writer that keeps writing.
 *
 * Every call must end in a bounded time, with an error if need be: the
 * executor has no timer of its own and waits for it, a stop included (after
 * it has withdrawn what is open at the venues).
 */
export interface ExecLogStore {
  /**
   * Add one event after the first `after` events. Resolves only once the event
   * is durable: a writer acts on nothing before that.
   * @param after how many events the writer has seen
   * @param ticket a new object for each event, which names this write to `wrote`
   * @throws LogConflict when the log holds another event there: this one was not written
   * @throws anything else when the outcome is not known: ask `wrote` before writing again
   */
  append(e: ExecEvent, after: number, ticket: object): Promise<void>;
  /**
   * After an append of unknown outcome: whether that very write is in the log.
   * False means it is not there now. It may still arrive, and then the next
   * append at the same place is a LogConflict: it cannot go unnoticed.
   * @throws LogConflict when another writer's event is in its place
   */
  wrote(after: number, ticket: object): Promise<boolean>;
  /**
   * Add a stop at whatever place is next, unless the log holds one. It waits
   * its turn behind the writes under way and no longer: writers that come
   * after it, however many, are served after it. Resolves only once the stop
   * is durable. Calling it again is harmless.
   * @param ticket a new object for each call, which names this write to `placeOf`
   * @returns where the log's first stop is, and whether this call wrote it
   * @throws when the outcome is not known, or nothing was written: ask `placeOf`
   */
  appendStop(e: StopEvent, ticket: object): Promise<{ place: number; written: boolean }>;
  /**
   * After an `appendStop` of unknown outcome: where that very write is in the
   * log, or null when it is not there now (it may still arrive).
   */
  placeOf(ticket: object): Promise<number | null>;
  /**
   * Every event, oldest first.
   * @throws when any of them is missing or cannot be read: the log is used whole or not at all
   */
  readAll(): Promise<readonly ExecEvent[]>;
  /**
   * How long ago, in milliseconds, the event at a place (1 is the first) was
   * written, by the one clock the log keeps for all its writers; null when it
   * has no time for it. A log without such a clock leaves this out.
   */
  age?(place: number): Promise<number | null>;
}

/**
 * An in-memory log. It keeps a frozen deep copy of every event, seeded or
 * appended (`copyEvent`), so a caller that keeps a reference to an event, an
 * intent or a fill cannot rewrite the log.
 * @param seed events to start from (each is copied); when they were written is not known
 * @param clock the clock the log keeps for all its writers; without one it has no times
 * @throws when an event, seeded or appended, is malformed (`copyEvent`)
 */
export function memoryLog(seed: readonly ExecEvent[] = [], clock?: Clock): ExecLogStore {
  if (!Array.isArray(seed)) refuse("the seed is not a list of events");
  // Not `map`, which skips a hole: a missing event is refused like any other that is not one.
  const events: ExecEvent[] = Array.from(seed, (e) => copyEvent(e));
  const tickets = new Map<number, object>();
  const times = new Map<number, number>();
  const taken = (after: number): never => {
    throw new LogConflict(
      `order log: ${String(events.length)} events, and the writer has seen ${String(after)}`,
    );
  };
  return {
    // eslint-disable-next-line @typescript-eslint/require-await -- the interface is asynchronous
    append: async (e, after, ticket) => {
      const copy = copyEvent(e);
      if (after !== events.length) taken(after);
      tickets.set(after, ticket);
      events.push(copy);
      if (clock) times.set(events.length, clock.now());
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- as above
    wrote: async (after, ticket) => {
      if (events.length <= after) return false;
      return tickets.get(after) === ticket || taken(after);
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- as above
    appendStop: async (e, ticket) => {
      const copy = copyEvent(e);
      const held = events.findIndex((x) => x.type === "stop");
      if (held >= 0) return { place: held + 1, written: false };
      tickets.set(events.length, ticket);
      events.push(copy);
      if (clock) times.set(events.length, clock.now());
      return { place: events.length, written: true };
    },
    placeOf: (ticket) => {
      const at = [...tickets].find(([, t]) => t === ticket);
      return Promise.resolve(at ? at[0] + 1 : null);
    },
    readAll: () => Promise.resolve([...events]),
    age: (place) => {
      const at = times.get(place);
      return Promise.resolve(clock && at !== undefined ? clock.now() - at : null);
    },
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
  /** The most the venue's order record ever said was filled: a lower figure later releases nothing. */
  venueFilledQty: bigint;
  /** What it said last. Lower than `venueFilledQty` only if the venue contradicted itself. */
  venueSaysQty: bigint;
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
  /** When the last attempt was logged; a send follows it within one landing window (`executor.ts`). */
  attemptedAt: number;
  /** The longest landing window any attempt was made with. */
  windowMs: number;
  /** Given up by an operator while it might still land. It is never sent again. */
  writtenOff: WriteOff | null;
  /** Unread fills an operator accepted, up to this much filled in all (`filledQty` included). */
  accepted: (WriteOff & { readonly upTo: bigint }) | null;
}

export interface WriteOff {
  readonly reason: string;
  readonly operator: string;
  readonly at: number;
}

/** A venue's starting point. */
export interface Baseline {
  readonly cashMicro: Micro;
  readonly positions: Readonly<Record<string, bigint>>;
  /**
   * Recorded before the first intent. Only such cash is capital the policy's
   * limits are shares of (the executor counts it for allowlisted venues
   * only): a venue added later cannot raise them. An order that was refused
   * leaves no intent, so it does not fix the capital.
   */
  readonly isCapital: boolean;
}

/** A fill, and the time it counts against the day and the week. */
export interface RecordedFill extends VenueFill {
  /**
   * The later of the venue's time and the time it was logged: a slow venue
   * clock cannot move it to an earlier day. A clock far ahead moves it to a
   * later one, and the fill counts against every day and week until then.
   */
  readonly countsAt: number;
}

export interface ExecState {
  orders: Map<string, LocalOrder>;
  baselines: Map<string, Baseline>;
  cursors: Map<string, number>;
  /** Fill ids recorded, by venue: a fill is applied once however often it is delivered. */
  fillIds: Map<string, Set<string>>;
  /** Every recorded fill by venue, matched to an order or not. */
  fills: Map<string, RecordedFill[]>;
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
/** An order that was written off as not landed, and has: the venue holds it, or filled some of it. */
export const landedAfterWriteOff = (o: LocalOrder): boolean =>
  o.writtenOff !== null && (isVenueStatus(o.status) || o.filledQty > 0n);
/**
 * An order that is, or may yet be, live at the venue: what the open-order
 * limits count. A recorded order that was abandoned before any attempt is
 * not, nor is one written off, until it lands after all. The answer is read
 * from the order's state each time and never kept as a running total, so its
 * share of a limit is given back once, however many ways it ends.
 */
export const maybeLive = (o: LocalOrder): boolean =>
  o.status === "open" ||
  o.status === "unknown" ||
  (o.status === "pending" && o.abandoned === null) ||
  (mayStillLand(o) && (o.writtenOff === null || landedAfterWriteOff(o)));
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
 * @param given the next event of the log
 * @throws when the event is malformed, or is a second intent under one key or a second baseline
 *   for one venue (the log is refused, not repaired). The order of events is not otherwise checked:
 *   a log written by hand can hold a fill before its order
 */
export function apply(s: ExecState, given: ExecEvent): void {
  // Checked and copied again here, whatever store it came from: the state never holds an
  // object the log's writer can still change.
  const e = copyEvent(given);
  switch (e.type) {
    case "baseline":
      // A second baseline would replace the starting cash and move the feed position.
      if (s.baselines.has(e.venueId)) return refuse(`a second baseline for ${e.venueId}`);
      s.baselines.set(
        e.venueId,
        Object.freeze({
          cashMicro: e.cashMicro,
          positions: e.positions,
          isCapital: s.orders.size === 0,
        }),
      );
      s.cursors.set(e.venueId, e.cursor);
      return;
    case "intent":
      // A second intent would reset the order: its attempts forgotten, its share of the limits released.
      if (s.orders.has(e.key)) return refuse(`a second intent under the key ${e.key}`);
      s.orders.set(e.key, {
        key: e.key,
        intent: e.intent,
        status: "pending",
        attempts: 0,
        venueOrderId: null,
        venueFilledQty: 0n,
        venueSaysQty: 0n,
        filledQty: 0n,
        fills: [],
        rejectReason: null,
        cancelRequested: false,
        confirmed: false,
        abandoned: null,
        attemptOpen: false,
        inDoubt: false,
        attemptedAt: 0,
        windowMs: 0,
        writtenOff: null,
        accepted: null,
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
      const fill = e.fill;
      const ids = s.fillIds.get(e.venueId) ?? new Set<string>();
      s.fillIds.set(e.venueId, ids);
      if (ids.has(fill.fillId)) return;
      ids.add(fill.fillId);
      s.fills.set(e.venueId, [
        ...(s.fills.get(e.venueId) ?? []),
        Object.freeze({ ...fill, countsAt: Math.max(fill.at, e.at) }),
      ]);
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
      o.attemptedAt = Math.max(o.attemptedAt, e.at);
      o.windowMs = Math.max(o.windowMs, e.windowMs);
      // An earlier attempt that never had an outcome may still land. What is learnt from here on is
      // about this one: "not sent" says nothing of the other.
      if (o.attemptOpen) o.inDoubt = true;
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
      o.venueSaysQty = e.venueFilledQty;
      if (e.venueFilledQty > o.venueFilledQty) o.venueFilledQty = e.venueFilledQty;
      o.rejectReason = e.rejectReason;
      o.confirmed = e.confirmed && e.status !== "open";
      o.attemptOpen = false;
      o.inDoubt = false;
      return;
    case "cancel_requested":
      o.cancelRequested = true;
      return;
    case "written_off": {
      const by: WriteOff = Object.freeze({ reason: e.reason, operator: e.operator, at: e.at });
      if (e.unreadQty > 0n) {
        // Only more than was accepted before is a new acceptance.
        const upTo = o.filledQty + e.unreadQty;
        if (o.accepted === null || upTo > o.accepted.upTo)
          o.accepted = Object.freeze({ ...by, upTo });
        return;
      }
      // The first one stands. The order is never sent again, and is cancelled if it turns up.
      o.writtenOff ??= by;
      o.abandoned ??= "written_off";
      o.cancelRequested = true;
      return;
    }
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
        Object.freeze({ ...b, positions: Object.freeze({ ...b.positions }) }),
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
