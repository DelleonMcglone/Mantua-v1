/**
 * Venue-gap recorder (owner sign-off 2026-12-07) — the two-key gate on
 * Kalshi. D-164 item 4 excludes Kalshi until Kalshi grants written
 * authorization for storage and internal benchmarking, and Kalshi's
 * Developer Agreement (§3.1, §3.5) bars both without it. So the Kalshi
 * adapter cannot be built without a `KalshiPermit`, and a permit is issued
 * only when BOTH hold:
 *
 *  1. the owner's switch: `KALSHI_RECORDING=1`;
 *  2. the authorization record, `docs/venues/kalshi-authorization.json`,
 *     says Kalshi granted written authorization, on a date, covering
 *     `storage` and `internal_benchmarking`, with a reference to the
 *     document. The record is committed by the owner; the agent never
 *     fills it in.
 *
 * Either key missing, and no Kalshi request is made at all. Pure.
 */

import authorizationRecord from "../../../../../docs/venues/kalshi-authorization.json" with { type: "json" };

/** What the written authorization must cover for the recorder to run. */
export const REQUIRED_SCOPES = ["storage", "internal_benchmarking"] as const;

export interface KalshiAuthorization {
  authorized: boolean;
  /** The date Kalshi granted it, YYYY-MM-DD. */
  grantedOn: string | null;
  /** What it covers, in REQUIRED_SCOPES' words (plus anything else it grants). */
  covers: readonly string[];
  /** Where the written authorization is kept (a document name, a ticket, an email subject). */
  reference: string | null;
}

const BRAND: unique symbol = Symbol("KalshiPermit");

/** Proof that both keys were checked. Only `kalshiPermit` makes one. */
export interface KalshiPermit {
  readonly [BRAND]: true;
  readonly grantedOn: string;
  readonly reference: string;
}

export type GateResult = { ok: true; permit: KalshiPermit } | { ok: false; reason: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Open the gate, or say which key is missing.
 * @param env the owner's switch (`KALSHI_RECORDING`)
 * @param auth the authorization record (defaults to the committed file)
 * @returns a permit, or the reason there is none
 */
export function kalshiPermit(
  env: { KALSHI_RECORDING?: string | undefined },
  auth: KalshiAuthorization = authorizationRecord,
): GateResult {
  if (env.KALSHI_RECORDING !== "1") {
    return { ok: false, reason: "KALSHI_RECORDING is not 1: the Kalshi side is off" };
  }
  if (!auth.authorized) {
    return {
      ok: false,
      reason:
        "no written authorization from Kalshi is recorded in docs/venues/kalshi-authorization.json (D-164 item 4)",
    };
  }
  if (auth.grantedOn === null || !DATE.test(auth.grantedOn)) {
    return { ok: false, reason: "the authorization record has no grant date (YYYY-MM-DD)" };
  }
  if (auth.reference === null || auth.reference.trim() === "") {
    return { ok: false, reason: "the authorization record names no document" };
  }
  const missing = REQUIRED_SCOPES.filter((s) => !auth.covers.includes(s));
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `the recorded authorization does not cover ${missing.join(" and ")}`,
    };
  }
  return {
    ok: true,
    permit: { [BRAND]: true, grantedOn: auth.grantedOn, reference: auth.reference },
  };
}
