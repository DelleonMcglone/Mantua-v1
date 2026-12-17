/**
 * D-183 — which analysis answers `mantua_analyze_market`, for the Sports
 * Agent (agent-chat.ts) and the home page's analyst (analyst-sports-tools.ts)
 * alike. A schedule league's game (every league but the NFL) has no Mantua
 * model: its read is the side's market price, the sportsbook line and the
 * stored facts (research.ts), and no forecast is recorded for it. Null
 * means the game is the NFL's: the caller runs its own analysis.
 *
 * The game is named as the tool allows: providerEventId with an
 * outcomeIndex (2 is a soccer game's Draw), a marketId, or a team with a
 * schedule league (its live or next game with a market).
 */
import { db } from "../../db/client.ts";
import { scheduleMarketSlates, scheduleSlate } from "../../routes/sports-slate.ts";
import { querySide, searchMarkets } from "../agent/read-tools.ts";
import { getMarketOverview, type SportsToolsDb } from "../sports/agent-sports-tools.ts";
import type { PublicSlate } from "../sports/public-slate.ts";
import { readProductionWeather } from "../weather/game-weather.ts";
import type { ScheduleSummaryGame } from "../sports/market-summary.ts";
import { isScheduleLeagueId, registryLeague, SCHEDULE_LEAGUES } from "./registry.ts";
import { marketEvent, scheduleResearchFor } from "./research-store.ts";

const EVENT_ID = /^\d{1,32}$/;

export async function scheduleAnalysisFor(
  dbx: SportsToolsDb,
  input: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  let providerEventId =
    typeof input["providerEventId"] === "string" ? input["providerEventId"] : undefined;
  let outcomeIndex = input["outcomeIndex"];
  const league = input["league"];
  if (providerEventId === undefined && typeof input["marketId"] === "string") {
    const found = await marketEvent(db, input["marketId"]);
    if (found) {
      providerEventId = found.providerEventId;
      outcomeIndex = found.outcomeIndex;
    }
  }
  if (
    providerEventId === undefined &&
    typeof input["team"] === "string" &&
    isScheduleLeagueId(league)
  ) {
    const team = input["team"].slice(0, 80);
    const { slates } = await scheduleMarketSlates([league]);
    const find = (from: readonly PublicSlate[]) => {
      const row = searchMarkets(from, { query: team, limit: 1 }, Date.now()).rows.at(0);
      return row
        ? from.flatMap((s) => s.events).find((e) => e.providerEventId === row.providerEventId)
        : undefined;
    };
    // D-189 — research does not wait for a funded market: a game with no
    // market (none created, or the seeder short of capital) is found in
    // the league's stored schedule and analysed from its facts.
    let event = find(slates);
    if (!event) {
      const reg = registryLeague(league);
      const schedule = reg ? await scheduleSlate(reg, undefined) : null;
      if (schedule && !("error" in schedule)) event = find([schedule]);
    }
    if (!event) {
      return {
        status: "not_found",
        note: `No ${league} game matches "${team}". Check the name with mantua_search_markets.`,
      };
    }
    providerEventId = event.providerEventId;
    outcomeIndex = querySide(event, team) ?? 0;
  }
  if (providerEventId !== undefined && EVENT_ID.test(providerEventId)) {
    const schedule = await scheduleResearchFor(
      db,
      providerEventId,
      outcomeIndex === 2 ? 2 : outcomeIndex === 1 ? 1 : 0,
      {
        overview: (id) => getMarketOverview(dbx, { providerEventId: id }),
        weather: readProductionWeather,
      },
    );
    if (schedule) return schedule as Record<string, unknown>;
  }
  if (outcomeIndex === 2) {
    return { status: "not_found", note: "Only a soccer game has a Draw market (outcomeIndex 2)." };
  }
  return null;
}

/**
 * D-183 — the Summary card's games outside the NFL (market-summary.ts):
 * every stored game of the leagues asked for that starts in the window,
 * with or without a market. A league whose read fails is left out.
 */
export async function readScheduleSummaryGames(
  leagues: "all" | readonly string[],
  from: Date,
  to: Date,
): Promise<ScheduleSummaryGame[]> {
  const ids = leagues === "all" ? SCHEDULE_LEAGUES.map((l) => l.leagueId) : leagues;
  const out: ScheduleSummaryGame[] = [];
  await Promise.all(
    ids.map(async (id) => {
      const league = registryLeague(id);
      if (!league) return;
      const slate = await scheduleSlate(league, { fromMs: from.getTime(), toMs: to.getTime() });
      if ("error" in slate) return;
      for (const e of slate.events) {
        out.push({
          league: id,
          providerEventId: e.providerEventId,
          homeTeam: e.home.name,
          awayTeam: e.away.name,
          startsAt: new Date(e.startsAt * 1000),
          status: e.status,
        });
      }
    }),
  );
  return out;
}
