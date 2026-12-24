/**
 * MKT-02 — what a contract comparison needs beyond the Task 013 spec. The
 * spec (`contract-spec/model.ts`) holds the payout, settlement and void
 * rules; it has no field for the league, the settlement currency, the
 * expiry as a time, the start of the game, the market's structure (two outcomes, or three with
 * the Draw) or a Draw leg (`MappedOutcome` has no draw). Those are given
 * here beside the spec, each nullable: a null is "not known" and can never
 * be read as a match.
 */

import type { ContractSpec } from "../contract-spec/model.ts";
import { LEAGUE_REGISTRY, type RegistryLeague } from "../schedule/registry.ts";

/** Home win, away win, or the Draw of a three-outcome market. */
export type Leg = "home" | "away" | "draw";

/** Two yes/no outcomes (a winner is always found), or three with the Draw. */
export type OutcomeStructure = "two_way" | "three_way";

export interface ContractTerms {
  spec: ContractSpec;
  /** The schedule registry's league id ("nfl", "epl"); null when not known. */
  league: string | null;
  /** The market's structure as the venue lists it; null when not known. */
  outcomes: OutcomeStructure | null;
  /**
   * The leg this contract's YES is, when the caller knows it. Null: read
   * from the spec's mapped winner. A Draw can only be given here.
   */
  leg: Leg | null;
  /** What the contract pays out in ("USD", "USDC"); null when not known. */
  settlementCurrency: string | null;
  /** When the contract expires, unix ms; null when not known. */
  expiryMs: number | null;
  /** When the venue says the game starts, unix ms; null when not known. */
  startsAtMs: number | null;
}

/** @returns the registry entry of a league id, or null for one Mantua does not list */
export function registryLeague(league: string | null): RegistryLeague | null {
  return LEAGUE_REGISTRY.find((l) => l.leagueId === league) ?? null;
}

/**
 * The leg a contract's YES pays on.
 * @param t the contract
 * @returns the leg, or null when it is not known or the given leg contradicts the spec
 */
export function legOf(t: ContractTerms): Leg | null {
  const { outcome, homeTeamKey, awayTeamKey } = t.spec.identity;
  const mapped: Leg | null =
    outcome?.kind !== "winner"
      ? null
      : outcome.teamKey === homeTeamKey
        ? "home"
        : outcome.teamKey === awayTeamKey
          ? "away"
          : null;
  if (t.leg === null) return mapped;
  if (t.leg === "draw") return outcome === null ? "draw" : null;
  return mapped === null || mapped === t.leg ? (outcome === null ? t.leg : mapped) : null;
}

/**
 * The expiry a spec publishes, when its last trading time is a date.
 * @param spec the spec
 * @returns unix ms, or null when the field is unknown or not a date
 */
export function expiryFromSpec(spec: ContractSpec): number | null {
  const f = spec.trading.lastTradingTime;
  if (f.status !== "known") return null;
  const ms = Date.parse(f.value);
  return Number.isFinite(ms) ? ms : null;
}

/** The latest time a JavaScript Date holds, in ms. */
const MAX_DATE_MS = 8.64e15;

/**
 * Whether a value is a time a Date can hold. A timestamp in other units
 * (nanoseconds, say) is far outside the range and is treated as not known
 * rather than thrown on (review MI-6), and so is a negative one: no game,
 * book or contract here is older than 1970.
 * @param ms the value
 * @returns true for a finite number of unix ms, not negative, within the Date range
 */
export function isTimeMs(ms: unknown): ms is number {
  return typeof ms === "number" && Number.isFinite(ms) && ms >= 0 && ms <= MAX_DATE_MS;
}
