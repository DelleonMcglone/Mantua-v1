/**
 * Task 012 (D-164) — the cross-venue view of one game at `as_of`: each
 * venue's home-win price, bid, ask, spread and depth within 2¢ of mid,
 * beside the Task 001 consensus and the Task 008 synthesis. Pure. The gap to
 * the consensus uses the consensus's payout probability under the
 * contract's own rules (Task 013), only for a spec-complete contract.
 *
 * Rules:
 *  - the venue's home-win price is the mid of its home-winner contract, or
 *    1 − the mid of its away-winner contract (bid and ask mirrored);
 *  - like with like (D-149): the consensus exists only before kickoff, so
 *    an in-play venue price is never compared with it;
 *  - a contract still in the review queue is shown, labelled, but no gap
 *    is computed from it; a stale contract shows no price at all;
 *  - a venue winner contract settles a tie at 50-50, so its price is not
 *    exactly P(home wins): the flags say so.
 * Operator-only (D-139 condition 2).
 */

import type { MatchGame } from "../odds/game-match.ts";
import type { ContractView } from "./market-view.ts";
import type { OrderBook } from "./model.ts";
import { roundP } from "./units.ts";

export interface CrossVenueInputs {
  game: MatchGame;
  asOf: number;
  contracts: readonly ContractView[];
  /** Depth within 2¢ of mid in dollars, by the winner contract's team key. */
  depth: Readonly<Partial<Record<string, number>>>;
  consensus: { pHome: number; asOf: number; books: number } | null;
  synthesis: { pHome: number; recordedAt: number; decision: string; version: string } | null;
  /** Why the synthesis is null, when it is not simply absent. */
  synthesisNote?: string | null;
  /**
   * Task 013, by contract id: whether the spec is complete, what is missing,
   * the consensus's payout probability under that contract's own rules, and
   * its equivalence class across venues.
   */
  specs?: Readonly<Partial<Record<string, ContractSpecView>>>;
}

export interface ContractSpecView {
  complete: boolean;
  missing: readonly string[];
  /** The consensus as an expected payout of this contract (Task 013 `payoutProbability`). */
  consensusPayout: number | null;
  equivalence: { classId: string | null; comparableVenues: readonly string[]; note: string };
}

/**
 * Dollars on both sides within `band` of `mid`, inclusive.
 * @param book the book
 * @param mid the mid price
 * @param band half-width in probability (0.02 = 2¢)
 */
export function depthWithin(book: OrderBook, mid: number, band: number): number {
  const lo = roundP(mid - band);
  const hi = roundP(mid + band);
  const bids = book.bids.filter((l) => l.price.prob >= lo).reduce((a, l) => a + l.sizeUsd, 0);
  const asks = book.asks.filter((l) => l.price.prob <= hi).reduce((a, l) => a + l.sizeUsd, 0);
  return roundP(bids + asks);
}

const winnerOf = (c: ContractView): string | null =>
  c.mapping.outcome?.kind === "winner" ? c.mapping.outcome.teamKey : null;

function venueRow(cs: readonly ContractView[], i: CrossVenueInputs, inPlay: boolean) {
  const home = cs.find((c) => winnerOf(c) === i.game.homeTeamKey);
  const away = cs.find((c) => winnerOf(c) === i.game.awayTeamKey);
  const pick = home && !home.stale ? home : away && !away.stale ? away : (home ?? away);
  if (!pick) return null;
  const t = pick.top;
  const mirrored = pick === away;
  const flip = (x: number | null) => (x === null ? null : roundP(1 - x));
  const pHome = t?.mid == null ? null : mirrored ? flip(t.mid) : t.mid;
  const review = pick.mapping.status !== "mapped";
  const spec = i.specs?.[pick.contract.contractId] ?? null;
  const specGap =
    spec === null
      ? "no contract spec"
      : !spec.complete
        ? `spec incomplete: ${spec.missing.join(", ")}`
        : null;
  const note = pick.stale
    ? `stale: ${pick.staleReasons.join(", ")}`
    : review
      ? "mapping awaiting the owner's review"
      : specGap !== null
        ? specGap
        : inPlay
          ? "in play: not synchronized with the pre-kickoff consensus"
          : i.consensus === null
            ? "no consensus at as_of"
            : null;
  const own = t?.mid ?? null;
  const e = spec?.consensusPayout ?? null;
  // The contract's own price against the consensus's payout under the contract's rules,
  // expressed for the home side (an away contract's gap changes sign).
  const gap = own !== null && e !== null ? (mirrored ? e - own : own - e) : null;
  const comparable = gap !== null && specGap === null && !review && !inPlay && i.consensus !== null;
  return {
    venue: pick.contract.venue,
    pHome,
    homeBid: t === null ? null : mirrored ? flip(t.bestAsk) : t.bestBid,
    homeAsk: t === null ? null : mirrored ? flip(t.bestBid) : t.bestAsk,
    spread: t?.spread ?? null,
    depth2cUsd: i.depth[winnerOf(pick) ?? ""] ?? null,
    source: mirrored ? ("away_contract" as const) : ("home_contract" as const),
    stale: pick.stale,
    staleReasons: pick.staleReasons,
    mappingStatus: pick.mapping.status,
    flags: pick.mapping.flags,
    venueTs: t?.venueTs ?? null,
    receivedAt: t?.receivedAt ?? null,
    consensusPayout: e,
    specComplete: spec?.complete ?? false,
    equivalence: spec?.equivalence ?? null,
    gapVsConsensusPts: comparable ? Math.round(gap * 10_000) / 100 : null,
    note,
  };
}

/**
 * Assemble the view.
 * @param i the game, as_of, the game's venue contracts (from getMarket), depth, consensus and synthesis
 */
export function crossVenue(i: CrossVenueInputs) {
  const inPlay = i.asOf >= i.game.kickoffMs;
  const winners = i.contracts.filter((c) => c.contract.marketKind === "moneyline");
  const byVenue = new Map<string, ContractView[]>();
  for (const c of winners)
    byVenue.set(c.contract.venue, [...(byVenue.get(c.contract.venue) ?? []), c]);
  const venues = [...byVenue.values()]
    .map((cs) => venueRow(cs, i, inPlay))
    .filter((r) => r !== null);
  return {
    gameId: i.game.gameId,
    asOf: i.asOf,
    kickoffMs: i.game.kickoffMs,
    homeTeamKey: i.game.homeTeamKey,
    awayTeamKey: i.game.awayTeamKey,
    inPlay,
    consensus: inPlay ? null : i.consensus,
    synthesis: i.synthesis,
    synthesisNote: i.synthesisNote ?? null,
    venues,
  };
}
