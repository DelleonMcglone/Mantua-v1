/**
 * How the server finds what the user named: the same lookups the paper
 * trade, the market card and the portfolio use. Their results stay here.
 */
import { db } from "../../db/client.ts";
import { getAgentWallet } from "../agent-wallet.ts";
import { sportsToolsDb } from "../agent-chat.ts";
import type { SupportedChainId } from "../chains.ts";
import {
  type PaperSideLookup,
  resolvePaperSide,
  type ScheduleSideLookup,
} from "../paper/paper-side.ts";
import { findScheduleTeamGame } from "../schedule/team-game.ts";
import { getGame, getMarketOverview } from "../sports/agent-sports-tools.ts";
import { readMarketPositions } from "../sports/market-positions.ts";
import { KNOWN_TEAM_NAMES, NFL_NAMES, nflTeamsNamed } from "../sports/nfl-team-words.ts";
import { type Lookups, NotResolved } from "./inputs.ts";
import { namesOf } from "./named.ts";

interface OverviewMarket {
  marketId?: unknown;
  outcomeIndex?: unknown;
  price?: { impliedProbabilityBps?: unknown } | null;
}

/**
 * The NFL's own lookup also takes part of a name, so "Miami Heat" would be
 * the Dolphins. Real money may follow this answer: a team is of the NFL here
 * only by whole words, and a city that has a team elsewhere is asked about.
 */
export function sideFinder(nfl: PaperSideLookup, schedule: ScheduleSideLookup): Lookups["side"] {
  return async (team, league, draw) => {
    // "LA" is the Rams' code in the data, and two teams' city to a user.
    const words = team.trim().toLowerCase() === "la" ? "Los Angeles" : team;
    const codes = nflTeamsNamed(words);
    if (league === "nfl" && codes.length === 0)
      return { ok: false, reason: `"${team}" is not an NFL team Mantua knows.` };
    if ((league === undefined || league === "nfl") && codes.length > 1)
      return { ok: false, reason: `"${team}" fits more than one NFL team. Say which one.` };
    const full = NFL_NAMES.get(codes[0] ?? "");
    const elsewhere = league !== undefined && league !== "nfl";
    const start = `${team.trim().toLowerCase().replace(/^the /, "")} `;
    // Former cities too: "St. Louis" is the Rams only when nobody else plays there.
    const city = KNOWN_TEAM_NAMES.some((n) => n.toLowerCase().startsWith(start));
    if (!elsewhere && city && (await schedule(team, undefined)).status !== "not_found")
      return { ok: false, reason: `"${team}" fits teams in more than one league. Say which team.` };
    const ofNfl = !elsewhere && full !== undefined;
    return (
      (await resolvePaperSide(
        { team: ofNfl ? full : team, league, ...(draw ? { outcomeIndex: 2 } : {}) },
        ofNfl ? nfl : () => Promise.resolve({ status: "not_found" }),
        schedule,
      )) ?? { ok: false, reason: "Name one team, so the game can be found." }
    );
  };
}

export const productionLookups = (privyUserId: string, chainId: SupportedChainId): Lookups => ({
  side: sideFinder(
    (name) => getGame(sportsToolsDb, { team: name }, new Date()),
    (name, inLeague) => findScheduleTeamGame(db, name, Date.now(), inLeague),
  ),
  teams: async (providerEventId) => {
    const game = (await namesOf(db, { providerEventId })).at(0);
    return game === undefined ? [] : [game.homeTeam, game.awayTeam];
  },
  markets: async (providerEventId) => {
    const found = (await getMarketOverview(sportsToolsDb, { providerEventId })) as {
      markets?: OverviewMarket[];
    };
    return (found.markets ?? []).flatMap((m) =>
      typeof m.marketId === "string" && typeof m.outcomeIndex === "number"
        ? [
            {
              marketId: m.marketId,
              outcomeIndex: m.outcomeIndex,
              priceBps:
                typeof m.price?.impliedProbabilityBps === "number"
                  ? m.price.impliedProbabilityBps
                  : null,
            },
          ]
        : [],
    );
  },
  held: async () => {
    const wallet = await getAgentWallet(privyUserId, chainId);
    if (!wallet) throw new NotResolved("No agent wallet is set up yet.");
    return readMarketPositions(wallet.address as `0x${string}`);
  },
});
