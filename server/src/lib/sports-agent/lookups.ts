/**
 * How the server finds what the user named: the same lookups the paper
 * trade, the market card and the portfolio use. Their results stay here.
 */
import { db } from "../../db/client.ts";
import { getAgentWallet } from "../agent-wallet.ts";
import { sportsToolsDb } from "../agent-chat.ts";
import type { SupportedChainId } from "../chains.ts";
import { resolvePaperSide } from "../paper/paper-side.ts";
import { findScheduleTeamGame } from "../schedule/team-game.ts";
import { getGame, getMarketOverview } from "../sports/agent-sports-tools.ts";
import { readMarketPositions } from "../sports/market-positions.ts";
import { type Lookups, NotResolved } from "./inputs.ts";

interface OverviewMarket {
  marketId?: unknown;
  outcomeIndex?: unknown;
  price?: { impliedProbabilityBps?: unknown } | null;
}

export const productionLookups = (privyUserId: string, chainId: SupportedChainId): Lookups => ({
  side: async (team, league, draw) =>
    (await resolvePaperSide(
      { team, league, ...(draw ? { outcomeIndex: 2 } : {}) },
      (name) => getGame(sportsToolsDb, { team: name }, new Date()),
      (name, inLeague) => findScheduleTeamGame(db, name, Date.now(), inLeague),
    )) ?? { ok: false, reason: "Name one team, so the game can be found." },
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
