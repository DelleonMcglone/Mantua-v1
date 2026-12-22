import { brier, logLossDetail, type Pair } from "../calibration/scores.ts";
import { calibrationErrors, reliabilityTable } from "../calibration/reliability.ts";
import { r2, type ExposurePosition } from "../exposure/types.ts";
import { usableDepth } from "../liquidity/capacity.ts";
import { registryLeague } from "../schedule/registry.ts";
import { decideScheduleSettlement, type SettleGame } from "../schedule/market-settle.ts";
import { RULE_SETS, ruleHash, ruleSetForSport } from "../settlement-rules/rulebook.ts";
import { makeBook, topOfBook } from "../venue-data/book.ts";
import { walkBook } from "../venue-data/executable.ts";
import type { BookSnapshot } from "../venue-data/model.ts";

export function moneyline(league: string) {
  const info = registryLeague(league);
  if (!info) throw new Error("Unsupported competition");
  const rule = RULE_SETS[ruleSetForSport(league === "nfl" ? null : info.sportId)];
  const sides = info.sportId === "soccer" ? ["home", "away", "draw"] : ["home", "away"];
  return {
    league,
    sport: info.sportId,
    market: sides.length === 3 ? "three-way moneyline" : "two-way moneyline",
    sides,
    rule: rule.id,
    ruleHash: ruleHash(rule),
  };
}

export type Market = ReturnType<typeof moneyline>;
export interface Result extends SettleGame {
  source: string;
  stale: boolean;
  availableAt: number;
  ruleHash: string;
}

// Analytical labels only. The settlement executor's confirmation and dispute
// checks are separate. A missing regulation score never becomes a soccer draw.
export function label(market: Market, result: Result, kickoff: number, reportAt: number) {
  if (
    !Number.isFinite(result.availableAt) ||
    result.availableAt > reportAt ||
    result.ruleHash !== market.ruleHash ||
    typeof result.stale !== "boolean" ||
    result.stale ||
    (result.status === "final" && result.availableAt < kickoff)
  )
    return "wait";
  if (
    market.league === "nfl" &&
    result.status === "final" &&
    result.homeScore !== null &&
    Number.isSafeInteger(result.homeScore) &&
    result.homeScore >= 0 &&
    result.homeScore === result.awayScore &&
    /^(Final\/\d*OT)?$/i.test(result.finalDetail ?? "")
  )
    return "void";
  const action = decideScheduleSettlement(result, market.sport, false);
  return action.kind === "resolve" ? action.winningOutcomeIndex : action.kind;
}

export function calibration(pairs: Pair[]) {
  const bins = reliabilityTable(pairs);
  return {
    n: pairs.length,
    brier: brier(pairs),
    logLoss: logLossDetail(pairs),
    ...calibrationErrors(bins),
    bins: bins.filter((b) => b.n),
  };
}

export interface DepthQuote extends Pick<
  BookSnapshot,
  "book" | "venueTs" | "receivedAt" | "contractId"
> {
  source: string;
  eventId: string;
  ruleHash: string;
  side: number;
}

export function liquidity(
  quote: DepthQuote,
  market: Market,
  at: number,
  maxAgeMs: number,
  size: number,
) {
  if (
    !Number.isInteger(quote.side) ||
    !market.sides[quote.side] ||
    !quote.contractId ||
    quote.ruleHash !== market.ruleHash
  )
    return { state: "unmatched" } as const;
  if (
    ![quote.venueTs, quote.receivedAt, at].every(Number.isFinite) ||
    quote.venueTs > quote.receivedAt ||
    quote.receivedAt > at
  )
    return { state: "unavailable" } as const;
  if (at - quote.venueTs > maxAgeMs) return { state: "stale" } as const;
  for (const levels of [quote.book.bids, quote.book.asks]) {
    if (
      new Set(levels.map((l) => l.price.prob)).size !== levels.length ||
      levels.some(
        (l) =>
          !Number.isFinite(l.price.prob) ||
          l.price.prob < 0 ||
          l.price.prob > 1 ||
          !Number.isFinite(l.sizeContracts) ||
          l.sizeContracts <= 0,
      )
    )
      return { state: "invalid" } as const;
  }
  const book = makeBook(quote.book.bids, quote.book.asks);
  const { spread, mid } = topOfBook(book);
  if (spread !== null && spread < 0) return { state: "crossed" } as const;
  const fill = walkBook(book, "buy", size);
  return {
    state: fill.complete ? "full" : fill.filledContracts > 0 ? "partial" : "empty",
    spread,
    mid,
    ageMs: at - quote.venueTs,
    displayed: fill.availableContracts,
    usable: usableDepth(fill.availableContracts, null),
    filled: fill.filledContracts,
    averageBeforeFees: fill.averagePrice,
    impactVsMid: fill.impactVsMid,
  } as const;
}

// Long YES holdings. Cost includes fees. Enumerate mutually exclusive payouts
// within each game before adding conservative loss bounds across games.
export interface Holding extends Pick<
  ExposurePosition,
  | "gameId"
  | "contractId"
  | "contracts"
  | "cost"
  | "voidRefund"
  | "openedAt"
  | "accountId"
  | "pending"
  | "stale"
> {
  side: number;
  ruleHash: string;
  accountType: "paper" | "live";
}
export function gameRisk(
  market: Market,
  gameId: string,
  at: number,
  positions: readonly Holding[],
) {
  const payouts = market.sides.map(() => 0);
  let cost = 0,
    refund = 0,
    unmarked = 0;
  const seen = new Set<string>();
  for (const p of positions) {
    if (
      p.gameId !== gameId ||
      p.ruleHash !== market.ruleHash ||
      !Number.isInteger(p.side) ||
      !market.sides[p.side] ||
      !p.contractId ||
      seen.has(p.contractId) ||
      !p.accountId ||
      p.accountId !== positions[0].accountId ||
      p.accountType !== positions[0].accountType ||
      !["live", "paper"].includes(p.accountType) ||
      !Number.isFinite(p.openedAt) ||
      p.openedAt > at ||
      p.pending ||
      ![p.cost, p.contracts, p.voidRefund].every((n) => Number.isFinite(n) && n >= 0) ||
      p.voidRefund > 1 ||
      !p.contracts
    )
      throw new Error("Incompatible or incomplete position");
    seen.add(p.contractId);
    cost += p.cost;
    refund += p.voidRefund * p.contracts;
    payouts[p.side] += p.contracts;
    if (p.stale) unmarked += p.cost;
  }
  return {
    cost,
    staleCost: unmarked,
    pnlByWinner: payouts.map((p) => r2(p - cost)),
    voidPnl: r2(refund - cost),
    lossBound: Math.max(0, cost - Math.min(refund, ...payouts)),
  };
}
