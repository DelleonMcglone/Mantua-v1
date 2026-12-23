import { isTradableStatus } from "./market-trade-core.ts";
import { hasDrawMarket } from "./side-price.ts";
import type { Side } from "./trade-ticket-core.ts";
import type { SlateEvent } from "./use-slate.ts";

export interface TicketLink {
  eventId: string;
  side?: Side | undefined;
  direction?: "buy" | "sell" | undefined;
  amount?: string | undefined;
  startsAt?: number | undefined;
}

// A Close link belongs to exactly one holding. Never carry its direction or
// balance to another event or to another outcome of the same event.
export function ticketPrefill(link: TicketLink | undefined, eventId: string, side: Side) {
  if (!link || link.eventId !== eventId || (link.side ?? 0) !== side) return {};
  return { initialDirection: link.direction, initialAmount: link.amount };
}

export function scheduleMarket(event: SlateEvent): boolean {
  return event.liveOdds === true && isTradableStatus(event.status) && !!event.marketPrices;
}

export function scheduleTicket(
  events: readonly SlateEvent[],
  pick: { eventId: string; side: Side } | null,
  enabled: boolean,
) {
  if (!enabled) return null;
  // Mirror the NFL desktop default only before a specific choice. A missing
  // linked event must never silently switch a position close to a new game.
  const event = pick
    ? events.find((e) => e.providerEventId === pick.eventId && scheduleMarket(e))
    : events.find(scheduleMarket);
  const side = pick?.side ?? 0;
  if (!event || (side === 2 && !hasDrawMarket(event))) return null;
  return { event, side };
}
