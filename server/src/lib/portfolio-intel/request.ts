/**
 * R2, R4, R5 — what a caller may ask, and the stored inputs it is
 * answered from.
 *
 * A request names an account type, contracts and sizes, and may set the
 * simulation seed and the longest lock-up. Any other field is a refusal,
 * not an ignored extra: a forecast, event, kickoff, time, cost, model,
 * capital, holding, limit or risk state sent by a caller is never
 * accepted quietly. as_of is the server's clock.
 *
 * The caller's object is read once: `once` copies the allowed fields, own
 * properties only, into a frozen plain object, the copy is checked, and
 * nothing but the copy is used after that. So a getter or a proxy that
 * answers differently the second time is never asked a second time, and
 * an inherited field is not seen at all.
 *
 * NOT ONE SNAPSHOT: the stored inputs are read by several queries, each as
 * of the same time but not in one database transaction. An event recorded
 * late, for a time before as_of, that lands between two of them can leave
 * the risk state, the capital and the holdings of one answer disagreeing.
 */

import type { DB } from "../../db/client.ts";
import { committedContext, readError, type Context } from "./context.ts";
import { storedEventsAt, storedSignalLoader } from "./forecast-read.ts";
import { storedModelsAt } from "./models-read.ts";
import type { AllocationRequest, CandidateRequest } from "./request-types.ts";
import {
  refId,
  storedCandidateAt,
  storedPortfolioAt,
  type ContractRef,
  type Read,
} from "./portfolio-read.ts";
import { riskStateAt } from "./risk-state-read.ts";
import type { AccountType } from "./types.ts";

export interface PortfolioRequest {
  accountType: AccountType;
  /** The contracts to consider. */
  candidates: readonly ContractRef[];
  /** The longest acceptable lock-up; null or absent: no bound. */
  maxLockupDays?: number | null;
  /** The simulation seed: the only risk option a caller has. */
  seed?: number;
}

/** The most contracts one request may name, and the most additions and the most reductions in one change. */
export const MAX_LISTED = 50;
/** Longer than any stored id: `<account id>:<contract id>` is at most 193 characters. */
const MAX_ID_LENGTH = 200;

/** A request that is not accepted; its message is the reason the caller is given. */
class NotAccepted extends Error {}
const refuse = (why: string): never => {
  throw new NotAccepted(why);
};

/**
 * Runs the copying and checking of a caller's object. Whatever it throws is a refusal, a getter that throws included.
 * @param f the copy and its checks
 */
export function accepted<T>(f: () => T): Read<T> {
  try {
    return { ok: true, value: f() };
  } catch (e) {
    return {
      ok: false,
      reason: e instanceof NotAccepted ? e.message : "the request could not be read",
    };
  }
}

type Copied = Readonly<Record<string, unknown>>;

/** The allowed own fields of a caller's object, each read once, in a frozen object with no prototype. Any other field is refused, enumerable or not. */
export function once(o: unknown, allowed: readonly string[], what: string): Copied {
  if (o === null || typeof o !== "object" || Array.isArray(o))
    return refuse(`${what} is not an object`);
  const keys = Reflect.ownKeys(o);
  const extra = keys.map(String).filter((k) => !allowed.includes(k));
  if (extra.length > 0)
    refuse(
      `${what} carries ${extra.sort().join(", ")}: these are read from stored data and never taken from a caller`,
    );
  const copy = Object.create(null) as Record<string, unknown>;
  for (const k of keys) copy[String(k)] = (o as Record<PropertyKey, unknown>)[k];
  return Object.freeze(copy);
}

/** A caller's list, its length and each entry read once, in a frozen list of at most `max`. */
export function listOnce<T>(
  xs: unknown,
  max: number,
  what: string,
  entry: (x: unknown) => T,
): readonly T[] {
  if (!Array.isArray(xs)) return refuse(`${what} are not a list`);
  const n: unknown = xs.length;
  if (!(typeof n === "number" && n <= max)) refuse(`${what} are more than ${String(max)}`);
  const copy: T[] = [];
  for (let k = 0; k < (n as number); k += 1)
    copy.push(entry(Object.hasOwn(xs, k) ? xs[k] : undefined));
  return Object.freeze(copy);
}

/** An id a caller names. */
export const idOf = (x: unknown, why: string): string =>
  typeof x === "string" && x !== "" && x.length <= MAX_ID_LENGTH ? x : refuse(why);

/** A number that passes the test; a numeric string never does. */
export const numberOf = (x: unknown, ok: (n: number) => boolean, why: string): number =>
  typeof x === "number" && Number.isFinite(x) && ok(x) ? x : refuse(why);

export const seedOf = (x: unknown): { seed?: number } =>
  x === undefined
    ? {}
    : { seed: numberOf(x, Number.isSafeInteger, "the seed is not a whole number") };

export const accountTypeOf = (x: unknown): AccountType =>
  x === "paper" || x === "live"
    ? x
    : refuse("the account type is neither paper nor live: the two are never combined");

/** The contract and side of a copied entry. */
export function refOf(x: Copied, what: string): ContractRef {
  const side = x["side"];
  return {
    contractId: idOf(x["contractId"], `${what} names no contract`),
    side:
      side === "yes" || side === "no" ? side : refuse(`${what} has a side other than yes or no`),
  };
}

/** Refuses a list that names one thing twice. */
export function distinct(ids: readonly string[], what: string): void {
  const twice = ids.find((id, k) => ids.indexOf(id) !== k);
  if (twice !== undefined) refuse(`${what} name ${twice} more than once`);
}

const requestOnce = (req: unknown): Read<PortfolioRequest> =>
  accepted(() => {
    const r = once(req, ["accountType", "candidates", "maxLockupDays", "seed"], "the request");
    const candidates = listOnce(r["candidates"], MAX_LISTED, "the candidates", (c) =>
      Object.freeze(refOf(once(c, ["contractId", "side"], "a candidate"), "a candidate")),
    );
    distinct(candidates.map(refId), "the candidates");
    const days = r["maxLockupDays"];
    return Object.freeze({
      accountType: accountTypeOf(r["accountType"]),
      candidates,
      ...(days === undefined
        ? {}
        : {
            maxLockupDays:
              days === null
                ? null
                : numberOf(days, (n) => n >= 0, "the longest lock-up is not a number of days"),
          }),
      ...seedOf(r["seed"]),
    });
  });

export interface ReadRequest {
  request: AllocationRequest;
  context: Context;
  /** Candidates with no usable stored record, each with the reason. */
  unavailable: { candidateId: string; reason: string }[];
}

/**
 * Everything one optimizer run uses, read at one time.
 * @param db the Drizzle client
 * @param given the caller's request, of any shape: only its checked copy is used
 * @param asOf the server's clock, unix ms
 * @returns the inputs, or the reason nothing can be sized and the account type when one was accepted
 */
export async function readRequest(
  db: DB,
  given: unknown,
  asOf: number,
): Promise<
  { ok: true; value: ReadRequest } | { ok: false; reason: string; accountType: AccountType | null }
> {
  const copy = requestOnce(given);
  if (!copy.ok) return { ...copy, accountType: null };
  const req = copy.value;
  const { accountType } = req;
  try {
    const context = committedContext(asOf, await riskStateAt(db, req.accountType, asOf));
    const portfolio = await storedPortfolioAt(db, req.accountType, asOf);
    if (!portfolio.ok) return { ...portfolio, accountType };
    const { positions, capitalUsd, availableUsd } = portfolio.value;
    const candidates: CandidateRequest[] = [];
    const unavailable: ReadRequest["unavailable"] = [];
    for (const c of req.candidates) {
      const x = await storedCandidateAt(db, c, asOf);
      // the NO of one token is the YES of the other: one contract, named two ways
      const same = x.ok && candidates.some((y) => y.contractId === x.value.contractId);
      if (same) return { ok: false, reason: "two candidates are the same contract", accountType };
      if (x.ok) candidates.push(x.value);
      else unavailable.push({ candidateId: refId(c), reason: `unavailable: ${x.reason}` });
    }
    const ids = [...positions, ...candidates].map((x) => x.eventId);
    return {
      ok: true,
      value: {
        context,
        unavailable,
        request: {
          asOf,
          accountType: req.accountType,
          capitalUsd,
          availableUsd,
          existing: positions,
          events: await storedEventsAt(db, ids, asOf),
          candidates,
          models: storedModelsAt(asOf),
          loadSignal: storedSignalLoader(db),
          ...(req.maxLockupDays === undefined ? {} : { maxLockupDays: req.maxLockupDays }),
          ...(req.seed === undefined ? {} : { seed: req.seed }),
        },
      },
    };
  } catch (e) {
    return {
      ok: false,
      reason: `the stored inputs could not be read: ${readError(e)}`,
      accountType,
    };
  }
}
