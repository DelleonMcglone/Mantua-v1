/**
 * The two questions the router asks about an order beyond price and size,
 * each answered by the module that owns it:
 *  - is this venue's contract the one asked for? Market intelligence's
 *    `compareContracts`, run here on the contracts' terms. A verdict is
 *    never taken from the caller. Ambiguous is a refusal, like different;
 *  - does the order fit the portfolio? Task 024's `checkExposure`, with the
 *    limits and settings read here from the risk policy, never given. An
 *    answer that cannot be computed is a refusal.
 *
 * What it takes on trust: the account (its equity, positions and games) and
 * the contract terms are the caller's own statement. They are checked for
 * form and against each other, not against a venue or a ledger. An account
 * that holds an equivalent contract the request does not offer is not
 * recognised as holding the same bet: its position limit is then counted
 * apart, and only the game, team and wider limits put the two together.
 *
 * Pure apart from reading the policy and settings files.
 */

import { checkExposure, type CheckContext } from "../exposure/check.ts";
import type { Capital } from "../exposure/allocation.ts";
import { modelAt, readModels, type GameMeta } from "../exposure/correlation-model.ts";
import { exposureSettingsAt, readExposureSettings } from "../exposure/settings.ts";
import type { ExposurePosition } from "../exposure/types.ts";
import { compareContracts } from "../market-intel/equivalence.ts";
import { legOf, type ContractTerms } from "../market-intel/terms.ts";
import type { PayoutRule } from "../scenarios/position-payout.ts";
import { readSettings, settingsAt } from "../sizing/settings.ts";
import { committedPolicy, policyLimitsAt } from "./policy-limits.ts";
import type { Micro, Side } from "./types.ts";

/** The account the order would join, as Task 024 reads it. Facts only: no limit is taken from here. */
export interface RouterExposure {
  /** The capital every limit is a share of (`equity`), in dollars. */
  readonly capital: Capital;
  /** Every open position of the account. */
  readonly positions: readonly ExposurePosition[];
  /** The games of the positions and of the order. */
  readonly games: ReadonlyMap<string, GameMeta>;
  /** Each game's P(home | decided); a game left out is valued at its price. */
  readonly pHome: ReadonlyMap<string, number>;
  readonly rules: ReadonlyMap<string, PayoutRule>;
}

export interface ContractAnswer {
  readonly ok: boolean;
  readonly code:
    | "asked_contract"
    | "equivalent_contract"
    | "not_equivalent"
    | "equivalence_ambiguous"
    | "equivalence_unknown";
  readonly detail: string;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The venue and contract id a contract's terms name, or null when they name none. */
export function listingOf(t: unknown): { venue: string; contractId: string } | null {
  const spec = (t as { spec?: { identity?: unknown } | null } | null | undefined)?.spec;
  const id = spec?.identity as { venue?: unknown; contractId?: unknown } | null | undefined;
  const venue = id?.venue;
  const contractId = id?.contractId;
  return typeof venue === "string" && typeof contractId === "string" && contractId !== ""
    ? { venue, contractId }
    : null;
}

/**
 * Whether a venue's contract may stand in for the one asked for.
 * @param asked the terms of the contract asked for
 * @param offered the terms of the venue's contract
 * @param same whether the two terms are the same data
 */
export function contractAnswer(
  asked: ContractTerms,
  offered: ContractTerms | null,
  same: boolean,
): ContractAnswer {
  if (offered === null || listingOf(offered) === null)
    return {
      ok: false,
      code: "equivalence_unknown",
      detail: "the terms of the venue's contract were not given; unknown is refused",
    };
  if (same) return { ok: true, code: "asked_contract", detail: "the contract asked for" };
  try {
    const e = compareContracts(asked, offered);
    if (e.verdict === "equivalent")
      return {
        ok: true,
        code: "equivalent_contract",
        detail: [e.summary, ...e.notes].join(". "),
      };
    return {
      ok: false,
      code: e.verdict === "not_equivalent" ? "not_equivalent" : "equivalence_ambiguous",
      detail: e.summary,
    };
  } catch (e) {
    return {
      ok: false,
      code: "equivalence_unknown",
      detail: `the contracts could not be compared: ${message(e)}`,
    };
  }
}

/** What the exposure check needs of one leg. */
export interface OrderLeg {
  readonly listing: { readonly venue: string; readonly contractId: string };
  readonly qty: bigint;
  /**
   * The most the leg can cost with fees (a buy): its whole quantity at its
   * limit, not at the levels the plan expects to take. A book that moves
   * inside the limit fills the leg at that.
   */
  readonly worstMicro: Micro;
}

export interface ExposureAnswer {
  readonly ok: boolean;
  readonly code: "exposure_ok" | "exposure_limit" | "exposure_unknown";
  readonly detail: string;
}

/** The limits of `limitUsage` that every new position counts against. */
const PORTFOLIO: ReadonlySet<string> = new Set([
  "maximum per day",
  "maximum per week",
  "maximum NFL exposure",
]);

const amount = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
const share = (x: unknown): boolean => amount(x) && x <= 1;
const text = (x: unknown): x is string => typeof x === "string" && x !== "";

/** @throws when the account is not data the check can be trusted on */
function checkedAccount(x: RouterExposure): void {
  const bad = (what: string): never => {
    throw new Error(what);
  };
  const c = x.capital as Partial<Record<keyof Capital, unknown>> | null | undefined;
  if (!amount(c?.equity) || c.equity === 0 || !amount(c.cash) || !amount(c.available))
    bad("the account's capital is not known");
  if (!Array.isArray(x.positions)) bad("the open positions are not a list");
  for (const p of x.positions as readonly (Partial<
    Record<keyof ExposurePosition, unknown>
  > | null)[])
    if (
      p === null ||
      typeof p !== "object" ||
      ![p.venue, p.contractId, p.gameId, p.teamKey, p.opponentKey].every(text) ||
      ![p.contracts, p.cost, p.openedAt, p.tiePayout, p.voidRefund].every(amount) ||
      ![p.paysOnHome, p.pending].every((b) => typeof b === "boolean")
    )
      bad("an open position is missing a field or holds a value that is not usable");
  if (!(x.games instanceof Map) || !(x.pHome instanceof Map) || !(x.rules instanceof Map))
    bad("the games, probabilities or payout rules are not maps");
  if (![...x.pHome.values()].every(share)) bad("a game's probability is not from 0 to 1");
}

/**
 * Whether an order fits the account under the policy in force.
 *
 * The legs are one bet (their contracts are the one asked for or equivalent
 * to it), so they are checked as one position at the most they can cost
 * together (`OrderLeg.worstMicro`): whatever part fills, at whatever prices
 * the legs' limits allow, uses no more of a limit than this. A second check
 * puts the order together with what the account already holds of the same
 * and equivalent contracts, because the first counts only the holding in the
 * order's own contract against the per-position limit.
 *
 * It answers for one order against the account as given. Two orders decided
 * from one account can each pass and together break a limit.
 *
 * A sell is accepted only when the account holds what is sold: it can then
 * only reduce exposure, and an account over a limit can still reduce.
 * @param o the order: its side, the contract asked for, its legs, and every contract found equivalent
 * @param given the account
 * @param now the time on the router's clock, unix ms
 */
export function exposureAnswer(
  o: {
    readonly side: Side;
    readonly asked: ContractTerms;
    readonly legs: readonly OrderLeg[];
    readonly listings: readonly { readonly venue: string; readonly contractId: string }[];
  },
  given: RouterExposure | null | undefined,
  now: number,
): ExposureAnswer {
  const unknown = (why: string): ExposureAnswer => ({
    ok: false,
    code: "exposure_unknown",
    detail: `the exposure check could not be computed: ${why}`,
  });
  if (given === null || given === undefined) return unknown("the account was not given");
  try {
    checkedAccount(given);
    const policy = committedPolicy();
    const l = policyLimitsAt(policy, now);
    const at = `risk policy version ${String(l.policyVersion)}`;
    const heldIn = (x: { venue: string; contractId: string }): ExposurePosition[] =>
      given.positions.filter((p) => p.venue === x.venue && p.contractId === x.contractId);
    const id = o.asked.spec.identity;
    const side = legOf(o.asked);
    const twoWay = side === "home" || side === "away";
    const known = o.listings.flatMap(heldIn);
    // The same contract cannot be on another game or team: one of the two statements is wrong.
    const disagrees = (p: ExposurePosition): boolean =>
      p.gameId !== id.canonicalGameId ||
      (twoWay &&
        (p.teamKey !== (side === "home" ? id.homeTeamKey : id.awayTeamKey) ||
          p.opponentKey !== (side === "home" ? id.awayTeamKey : id.homeTeamKey) ||
          p.paysOnHome !== (side === "home")));
    const odd = known.find(disagrees);
    if (odd)
      return unknown(
        `the account's position in ${odd.contractId} names another game or team than the contract's terms`,
      );
    if (o.side === "sell") {
      for (const { listing } of o.legs) {
        // Every leg of one listing together: two legs cannot each sell the same holding.
        const selling = o.legs
          .filter(
            (x) => x.listing.venue === listing.venue && x.listing.contractId === listing.contractId,
          )
          .reduce((a, x) => a + x.qty, 0n);
        const held = heldIn(listing)
          .filter((p) => !p.pending)
          .reduce((a, p) => a + p.contracts, 0);
        if (held < Number(selling))
          return unknown(
            `the account does not hold the ${String(selling)} contracts of ${listing.contractId} to sell`,
          );
      }
      return {
        ok: true,
        code: "exposure_ok",
        detail: `the order only reduces a position the account holds (${at})`,
      };
    }
    if (l.capitalFloorUsd !== null && given.capital.equity < l.capitalFloorUsd)
      return {
        ok: false,
        code: "exposure_limit",
        detail: `equity is below the policy's capital floor (${at})`,
      };
    const sizing = settingsAt(readSettings(undefined, policy).versions, now, policy);
    if (!sizing) return unknown("no sizing settings are in force at the decision time");
    // A position pays on one of the game's two teams: a Draw, a spread or a total cannot be stated as one.
    if (id.marketKind !== "moneyline" || !twoWay)
      return unknown("the contract does not pay on one team winning");
    const game = id.canonicalGameId === null ? undefined : given.games.get(id.canonicalGameId);
    if (
      !game ||
      game.gameId !== id.canonicalGameId ||
      !text(game.week) ||
      !text(game.home) ||
      !text(game.away)
    )
      return unknown("the contract's game was not given");
    if (game.home !== id.homeTeamKey || game.away !== id.awayTeamKey)
      return unknown("the game given does not have the contract's teams");
    const cost = Number(o.legs.reduce((a, x) => a + x.worstMicro, 0n)) / 1e6;
    const contracts = Number(o.legs.reduce((a, x) => a + x.qty, 0n));
    if (!amount(cost) || !amount(contracts) || contracts === 0)
      return unknown("the order has no usable cost or size");
    const only = o.legs.length === 1 ? o.legs.at(0)?.listing : undefined;
    const proposed: ExposurePosition = {
      accountId: "simulation",
      venue: (only ?? id).venue,
      contractId: (only ?? id).contractId,
      gameId: game.gameId,
      teamKey: side === "home" ? game.home : game.away,
      opponentKey: side === "home" ? game.away : game.home,
      paysOnHome: side === "home",
      week: game.week,
      kickoffMs: null,
      contractType: "moneyline",
      callType: "none",
      signal: "none",
      thesis: "none",
      settlementSource: "unknown",
      factors: null,
      contracts,
      cost,
      exitValue: cost,
      stale: false,
      pending: false,
      // The cautious reading, as `exposure/fit.ts` takes it: a tie pays nothing, a void refunds the price.
      tiePayout: 0,
      voidRefund: cost / contracts,
      openedAt: now,
    };
    const ctx: CheckContext = {
      model: modelAt(readModels(), now),
      games: given.games,
      pHome: given.pHome,
      rules: given.rules,
      settings: exposureSettingsAt(readExposureSettings(undefined, policy), now, policy),
      capitalUsd: given.capital.equity,
      limits: sizing.settings,
      asOf: now,
    };
    const held = [...new Set(known)];
    const checks = [
      checkExposure(proposed, { capital: given.capital, positions: given.positions }, ctx),
    ];
    if (held.length > 0) {
      const all = [...held, proposed];
      const sum = (f: (p: ExposurePosition) => number): number => all.reduce((a, p) => a + f(p), 0);
      const whole = {
        ...proposed,
        contracts: sum((p) => p.contracts),
        cost: sum((p) => p.cost),
        exitValue: sum((p) => p.cost),
        voidRefund: sum((p) => p.cost) / sum((p) => p.contracts),
        // When the oldest part was opened: what is new today is counted by the first check.
        openedAt: Math.min(...all.map((p) => p.openedAt)),
      };
      const others = given.positions.filter((p) => !held.includes(p));
      checks.push(checkExposure(whole, { capital: given.capital, positions: others }, ctx));
    }
    const numbers = checks.flatMap((c) => [
      c.badWeek.after,
      ...c.limits.flatMap((x) => [x.limitUsd, x.usedAfter, x.shareAfter]),
    ]);
    if (!numbers.every(Number.isFinite)) return unknown("a figure in the check is not a number");
    const most = `counted at ${cost.toFixed(2)} dollars, the most it can cost`;
    // The check leaves out a limit whose use, in whole cents, the order does not change. An order
    // of less than half a cent on a limit already used up is over it all the same.
    const own = new Set([proposed.contractId, proposed.gameId, proposed.teamKey]);
    const over = checks.flatMap((c) =>
      c.limits
        .filter((x) => x.status === "breached" && (PORTFOLIO.has(x.limit) || own.has(x.scope)))
        .map(
          (x) => `${x.limit} (${x.scope}): ${String(x.usedAfter)} of ${String(x.limitUsd)} dollars`,
        ),
    );
    const why = new Set([...checks.flatMap((c) => c.reasons), ...over]);
    if (why.size > 0 || checks.some((c) => !c.ok))
      return {
        ok: false,
        code: "exposure_limit",
        detail: `${[...why].join("; ")}; the order is ${most} (${at})`,
      };
    return {
      ok: true,
      code: "exposure_ok",
      detail: `no limit would be breached; the order is ${most} (${at})`,
    };
  } catch (e) {
    return unknown(message(e));
  }
}
