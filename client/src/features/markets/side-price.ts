/**
 * The sides of a game's market and what each costs (D-183).
 *
 * The NFL has two sides and one number: the home market's price, with the
 * away price as its complement. A schedule league's game carries each
 * market's own price in `marketPrices`, and a soccer game has a third
 * side, the Draw. These helpers answer for both, so the row, the ticket
 * and the matchup read a side's price and name one way.
 */
import { formatProbability, type FormattedProbability } from "./probability-source.ts";
import type { Side } from "./trade-ticket-core.ts";
import type { SlateEvent } from "./use-slate.ts";

export const DRAW_SIDE = 2 as const;

/** True when the game has a Draw market. */
export function hasDrawMarket(event: Pick<SlateEvent, "marketPrices">): boolean {
  return typeof event.marketPrices?.drawBps === "number";
}

/** The sides a ticket offers, in the order the NFL ticket shows them. */
export function marketSides(event: Pick<SlateEvent, "marketPrices">): Side[] {
  return hasDrawMarket(event) ? [0, DRAW_SIDE, 1] : [0, 1];
}

/** A side's price in bps, or undefined when the game has no price. */
export function sidePriceBps(
  event: Pick<SlateEvent, "homeWinProbabilityBps" | "marketPrices">,
  side: Side,
): number | undefined {
  const own = event.marketPrices;
  if (own) return side === 0 ? own.homeBps : side === 1 ? own.awayBps : own.drawBps;
  const home = event.homeWinProbabilityBps;
  if (typeof home !== "number" || side === DRAW_SIDE) return undefined;
  return side === 0 ? home : 10_000 - home;
}

/** A side's price as the board shows it ("62¢"), or a dash. */
export function formatSidePrice(
  event: Pick<SlateEvent, "homeWinProbabilityBps" | "marketPrices">,
  side: Side,
): FormattedProbability {
  return formatProbability(sidePriceBps(event, side), 0);
}

/** A side's name: the team, or "Draw". */
export function sideName(event: Pick<SlateEvent, "home" | "away">, side: Side): string {
  return side === 0 ? event.home.name : side === 1 ? event.away.name : "Draw";
}

/** When a side's contract pays: "if the Chiefs win", "if the game ends
 *  in a draw". */
export function sidePaysIf(name: string): string {
  return name === "Draw" ? "if the game ends in a draw" : `if the ${name} win`;
}

/** The game as a line of text. A game with a Draw market is soccer, which
 *  writes the home side first; the others write the visitors first. */
export function matchupLine(event: Pick<SlateEvent, "home" | "away" | "marketPrices">): string {
  return hasDrawMarket(event)
    ? `${event.home.name} v ${event.away.name}`
    : `${event.away.name} at ${event.home.name}`;
}

/** A side's short label for a price button. */
export function sideShort(event: Pick<SlateEvent, "home" | "away">, side: Side): string {
  return side === 0 ? event.home.abbreviation : side === 1 ? event.away.abbreviation : "Draw";
}
