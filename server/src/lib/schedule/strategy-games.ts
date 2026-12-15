/**
 * D-183 — armed strategies (take profit, stop loss, exposure) on every
 * league's markets, not the NFL's alone. The NFL's games come from its
 * provider slate (routes/strategies.ts, routes/cron-strategies.ts); the
 * other leagues' come from here: their stored games that have a Mantua
 * market, each outcome priced from its own pool as on the league page.
 *
 * A two-way game has one pool (the away side is its complement); a soccer
 * game has three, the Draw among them (D-183). So a tick is built per
 * outcome from that outcome's own price, never as a complement of another.
 * A price that could not be read is null, and nothing fires on it.
 */
import { computeMarketId } from "../market-id.ts";
import { isVoidStatus, MAX_EVENT_DURATION_SECONDS } from "../sports/provider.ts";
import type { ProviderEventStatus } from "../sports/provider.ts";
import type { PublicSlate } from "../sports/public-slate.ts";
import type { MarketTick } from "../sports/strategies.ts";
import { DRAW_OUTCOME_INDEX } from "./market-plan.ts";
import { registryLeague } from "./registry.ts";

/** One market a strategy can be armed on, as the preview lists it. */
export interface StrategyCandidate {
  marketId: `0x${string}`;
  side: "yes";
  label: string;
  league: string;
  startsAt: number;
}

/**
 * The outcomes of a game in a league with markets: home and away, and in
 * soccer the Draw (D-183: a soccer game's markets are opened as three, from
 * a line that always has a Draw). Read from the league, not the prices, so
 * a final game whose prices are no longer read still gives its Draw tick.
 */
function outcomesOf(league: string): (0 | 1 | 2)[] {
  return registryLeague(league)?.sportId === "soccer" ? [0, 1, DRAW_OUTCOME_INDEX] : [0, 1];
}

function marketIdOf(providerEventId: string, outcomeIndex: 0 | 1 | 2): `0x${string}` {
  return computeMarketId({ providerEventId, marketType: "moneyline", outcomeIndex });
}

/**
 * The markets a strategy's team text can name, in the leagues other than
 * the NFL. `slates` are games with markets only (scheduleMarketSlates).
 * A Draw is named by "draw" or by either team's name.
 *
 * @param slates the other leagues' games that have markets
 * @param teamQuery the team the user named, lower case, if any
 * @param nowSeconds the time; a game already started is not offered
 */
export function scheduleStrategyCandidates(
  slates: readonly PublicSlate[],
  teamQuery: string | undefined,
  nowSeconds: number,
): StrategyCandidate[] {
  const q = teamQuery?.toLowerCase();
  const out: StrategyCandidate[] = [];
  for (const slate of slates) {
    for (const event of slate.events) {
      if (event.startsAt < nowSeconds) continue;
      const homeName = `${event.home.name} ${event.home.abbreviation}`.toLowerCase();
      const awayName = `${event.away.name} ${event.away.abbreviation}`.toLowerCase();
      for (const outcome of outcomesOf(slate.league)) {
        const named =
          outcome === 0 ? homeName : outcome === 1 ? awayName : `draw ${homeName} ${awayName}`;
        if (q && !named.includes(q)) continue;
        out.push({
          marketId: marketIdOf(event.providerEventId, outcome),
          side: "yes",
          label:
            outcome === DRAW_OUTCOME_INDEX
              ? `Draw: ${event.home.name} v ${event.away.name}`
              : outcome === 0
                ? `${event.home.name} to beat ${event.away.name}`
                : `${event.away.name} to beat ${event.home.name}`,
          league: slate.league,
          startsAt: event.startsAt,
        });
      }
    }
  }
  return out;
}

/** The status vocabulary's void test, for a slate's free-text status. */
function isVoid(status: string): boolean {
  return isVoidStatus(status as ProviderEventStatus);
}

/**
 * Game-state and price ticks for the other leagues' markets. Each outcome
 * carries its own pool's price (`marketPrices`, read by the slate); with no
 * price read, the tick's price is null. Frozen on final or void, or at the
 * D-103 backstop, as the NFL's ticks are. A delayed slate gives no ticks.
 */
export function scheduleStrategyTicks(
  slates: readonly PublicSlate[],
  nowSeconds: number,
): MarketTick[] {
  const ticks: MarketTick[] = [];
  for (const slate of slates) {
    if (slate.delayed) continue;
    for (const event of slate.events) {
      const resolved = event.status === "final" || isVoid(event.status);
      const frozen = resolved || event.startsAt + MAX_EVENT_DURATION_SECONDS <= nowSeconds;
      const prices = event.marketPrices;
      for (const outcome of outcomesOf(slate.league)) {
        const bps =
          outcome === 0 ? prices?.homeBps : outcome === 1 ? prices?.awayBps : prices?.drawBps;
        ticks.push({
          marketId: marketIdOf(event.providerEventId, outcome),
          impliedProbBps: typeof bps === "number" ? bps : null,
          frozen,
          resolved,
        });
      }
    }
  }
  return ticks;
}
