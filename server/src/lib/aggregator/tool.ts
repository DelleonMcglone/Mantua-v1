/**
 * Market aggregator — `mantua_compare_platforms`, the chat form of the
 * comparison page: "where can I trade Bears–Jaguars" returns the same rows
 * the page shows (Mantua, Polymarket, Kalshi: price, fees, cost for a
 * stake, spread, liquidity), and on request a summary of each platform's
 * price history with the path of the CSV.
 */
import {
  AGGREGATOR_LEAGUES,
  aggregateHistory,
  aggregateMarkets,
  clampStake,
  type AggregatorDeps,
} from "./aggregate.ts";
import { seriesSummary } from "./series.ts";

export interface ComparePlatformsInput {
  query?: unknown;
  stakeUsd?: unknown;
  includeHistory?: unknown;
  /** D-183 — one league; absent, the NFL then every other league. */
  league?: unknown;
}

export const COMPARE_PLATFORMS_TOOL_NAME = "mantua_compare_platforms";

export async function comparePlatforms(
  deps: AggregatorDeps,
  input: ComparePlatformsInput,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const query = typeof input.query === "string" ? input.query.trim().slice(0, 80) : "";
  if (query.length < 2) {
    return { status: "bad_input", note: "Pass `query`: a team, a matchup or a game." };
  }
  const league =
    typeof input.league === "string" &&
    (AGGREGATOR_LEAGUES as readonly string[]).includes(input.league.toLowerCase())
      ? input.league.toLowerCase()
      : undefined;
  const result = await aggregateMarkets(
    deps,
    { query, stakeUsd: clampStake(input.stakeUsd), ...(league ? { league } : {}) },
    now,
  );
  if (result.status !== "ok") return { ...result };
  const comparePath = `/?open=compare&q=${encodeURIComponent(query)}`;
  const first = result.results.at(0);
  let history: Record<string, unknown> | undefined;
  if (input.includeHistory === true && first) {
    const h = await aggregateHistory(
      deps,
      {
        providerEventId: first.providerEventId,
        side: first.side,
        ...(first.league ? { league: first.league } : {}),
      },
      now,
    );
    history =
      h.status === "ok"
        ? {
            game: h.matchup,
            team: h.team,
            series: h.series.map(seriesSummary),
            csvPath: `${first.historyPath}&format=csv`,
            notes: h.notes,
          }
        : { status: h.status, note: h.note };
  }
  return {
    ...result,
    comparePath,
    ...(history ? { history } : {}),
    next: "Answer with one row per platform for the SAME team, in this order: Mantua, Polymarket, Kalshi. For each: price, the fee rule in a few words, the all-in cost for the stake (cost.totalUsd and cost.effectivePrice) and the spread and liquidity where returned. A platform with status no_market is 'no market found'; unavailable, or any null field, is 'unavailable': never fill one in. When a platform's fee.ratesConfirmed is false, say in the same sentence as the fee that its rates are not confirmed first-hand (fee.caveat says why) and never state them as fact. A cost.totalUsd on Polymarket or Kalshi is contracts plus a fee on top and can be over the stake; on Mantua the fee is inside the stake. Each price's time is priceAsOf (when it was read or captured). The Kalshi link is its list of the league's games, not the one game. Off the NFL there is no Mantua estimate: give none. A soccer game's Draw is priced when the search says \"draw\" (side draw); say \"the Draw\", not a team. These are places to trade and what each costs, not a recommendation and not an edge; Mantua places no orders on other platforms. Point to the comparison page (comparePath) for the side-by-side table, the chart and the CSV.",
  };
}
