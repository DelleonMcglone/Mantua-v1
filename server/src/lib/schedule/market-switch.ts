/**
 * The owner's switch for opening markets on schedule leagues (D-183).
 *
 * `SCHEDULE_MARKET_LEAGUES` unset or empty: off, and no market is created.
 * A comma list of league ids ("nba,epl") opens those leagues; "all" opens
 * every schedule league. Opening a market seeds its pool with the
 * operator's USDC, which is why this is the owner's to set.
 *
 * The NFL is never in the answer: its markets come from its own pipeline.
 * An id this file does not know is ignored and reported, never guessed.
 *
 * Settlement does not read this switch. A market that exists settles
 * whether or not its league is still open for new ones.
 */
import { SCHEDULE_LEAGUES, type RegistryLeague } from "./registry.ts";

export interface MarketSwitch {
  leagues: RegistryLeague[];
  /** Ids in the value that name no schedule league. */
  unknown: string[];
}

/** Leagues that can take schedule markets at all: every league the
 *  schedule sync stores, which is every one but the NFL. */
export function scheduleMarketLeagues(): RegistryLeague[] {
  return [...SCHEDULE_LEAGUES];
}

export function readMarketSwitch(value: string | undefined): MarketSwitch {
  const all = scheduleMarketLeagues();
  const ids = (value ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s !== "");
  if (ids.includes("all")) return { leagues: all, unknown: [] };
  const wanted = new Set(ids);
  return {
    leagues: all.filter((l) => wanted.has(l.leagueId)),
    unknown: [...wanted].filter((id) => !all.some((l) => l.leagueId === id)).sort(),
  };
}
