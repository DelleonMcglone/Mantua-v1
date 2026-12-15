import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { env } from "../env.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import { logger } from "../lib/logger.ts";
import { type LeagueOpening, openLeagueMarkets } from "../lib/schedule/market-run.ts";
import { readMarketSwitch, scheduleMarketLeagues } from "../lib/schedule/market-switch.ts";
import { marketSignerWallet } from "../lib/sports/markets-onchain.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";

export const cronScheduleMarketsRouter = Router();

/**
 * GET /api/cron/schedule-markets[?league=nba] — open markets on schedule
 * leagues (D-183): every league but the NFL, whose own sync opens its own.
 *
 * For each league it plans the markets its stored games qualify for (a
 * recent sportsbook line, an announced start inside three days; three
 * markets for soccer, two otherwise) and, where the owner's
 * `SCHEDULE_MARKET_LEAGUES` switch names the league, creates the ones that
 * do not exist yet through the same on-chain path as the NFL's.
 *
 * **Creates nothing unless the switch names the league and a signer is
 * configured.** Either way the answer shows what each league would get,
 * which is how the switch is checked before it is turned on. One pass
 * opens at most `SCHEDULE_MARKETS_PER_RUN` new markets, soonest games
 * first.
 */
cronScheduleMarketsRouter.get(
  "/api/cron/schedule-markets",
  requireCronSecret,
  async (req: Request, res: Response) => {
    const all = scheduleMarketLeagues();
    const only = req.query.league;
    if (only !== undefined && !all.some((l) => l.leagueId === only)) {
      res.status(400).json({ error: "Unknown league", code: "BAD_LEAGUE" });
      return;
    }
    const sw = readMarketSwitch(env.SCHEDULE_MARKET_LEAGUES);
    const openIds = new Set(sw.leagues.map((l) => l.leagueId));
    const chainId = ARC_CHAIN_ID;
    const nowSeconds = Math.floor(Date.now() / 1000);
    let budget = env.SCHEDULE_MARKETS_PER_RUN;
    let failures = 0;
    const leagues: Record<string, LeagueOpening | { error: string }> = {};

    for (const league of all) {
      if (only !== undefined && league.leagueId !== only) continue;
      try {
        const opened = await openLeagueMarkets(db, league, {
          open: openIds.has(league.leagueId),
          chainId,
          nowSeconds,
          budget,
        });
        budget = Math.max(0, budget - opened.sent);
        failures += opened.creation?.failures.length ?? 0;
        leagues[league.leagueId] = opened;
      } catch (err) {
        failures += 1;
        logger.error({ league: league.leagueId, err }, "schedule-markets: league failed");
        leagues[league.leagueId] = { error: err instanceof Error ? err.message : String(err) };
      }
    }
    if (sw.unknown.length > 0) {
      logger.warn({ unknown: sw.unknown }, "schedule-markets: switch names unknown leagues");
    }
    res.status(failures > 0 ? 207 : 200).json({
      ok: failures === 0,
      switch: { open: [...openIds], unknown: sw.unknown },
      signer: marketSignerWallet(chainId) !== null,
      leagues,
    });
  },
);
