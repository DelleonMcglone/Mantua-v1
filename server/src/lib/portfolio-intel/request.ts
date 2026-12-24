/**
 * R2, R4, R5 — what a caller may ask, and the stored inputs it is
 * answered from.
 *
 * A request names an account type, contracts and sizes, and may set the
 * simulation seed and the longest lock-up. Any other field is a refusal,
 * not an ignored extra: a forecast, event, kickoff, time, cost, model,
 * capital, holding, limit or risk state sent by a caller is never
 * accepted quietly. as_of is the server's clock.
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

/** Why an object holds something other than the allowed fields, or null. */
export function fieldsProblem(o: unknown, allowed: readonly string[], what: string): string | null {
  if (o === null || typeof o !== "object" || Array.isArray(o)) return `${what} is not an object`;
  const extra = Reflect.ownKeys(o)
    .map(String)
    .filter((k) => !allowed.includes(k));
  return extra.length > 0
    ? `${what} carries ${extra.sort().join(", ")}: these are read from stored data and never taken from a caller`
    : null;
}

/** Why a contract reference cannot be read, or null. */
export function refProblem(c: unknown, more: readonly string[], what: string): string | null {
  const bad = fieldsProblem(c, ["contractId", "side", ...more], what);
  if (bad !== null) return bad;
  const x = c as Record<string, unknown>;
  if (typeof x["contractId"] !== "string" || x["contractId"] === "")
    return `${what} names no contract`;
  return x["side"] === "yes" || x["side"] === "no"
    ? null
    : `${what} has a side other than yes or no`;
}

export const accountTypeProblem = (t: unknown): string | null =>
  t === "paper" || t === "live"
    ? null
    : "the account type is neither paper nor live: the two are never combined";

function problemOf(req: unknown): string | null {
  const bad = fieldsProblem(
    req,
    ["accountType", "candidates", "maxLockupDays", "seed"],
    "the request",
  );
  if (bad !== null) return bad;
  const r = req as Record<string, unknown>;
  const type = accountTypeProblem(r["accountType"]);
  if (type !== null) return type;
  if (!Array.isArray(r["candidates"])) return "the candidates are not a list";
  for (const c of r["candidates"] as unknown[]) {
    const why = refProblem(c, [], "a candidate");
    if (why !== null) return why;
  }
  return null;
}

export interface ReadRequest {
  request: AllocationRequest;
  context: Context;
  /** Candidates with no usable stored record, each with the reason. */
  unavailable: { candidateId: string; reason: string }[];
}

/**
 * Everything one optimizer run uses, read at one time.
 * @param db the Drizzle client
 * @param req the caller's request
 * @param asOf the server's clock, unix ms
 * @returns the inputs, or the reason nothing can be sized
 */
export async function readRequest(
  db: DB,
  req: PortfolioRequest,
  asOf: number,
): Promise<Read<ReadRequest>> {
  const why = problemOf(req);
  if (why !== null) return { ok: false, reason: why };
  try {
    const context = committedContext(asOf, await riskStateAt(db, req.accountType, asOf));
    const portfolio = await storedPortfolioAt(db, req.accountType, asOf);
    if (!portfolio.ok) return portfolio;
    const { positions, capitalUsd, availableUsd } = portfolio.value;
    const candidates: CandidateRequest[] = [];
    const unavailable: ReadRequest["unavailable"] = [];
    for (const c of req.candidates) {
      const x = await storedCandidateAt(db, c, asOf);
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
    return { ok: false, reason: `the stored inputs could not be read: ${readError(e)}` };
  }
}
