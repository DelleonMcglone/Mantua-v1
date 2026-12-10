/**
 * Task 115 — `mantua_season_analysis`: what this season's stored games say
 * about a team, or two, without picking a winner.
 *
 * Input: `team` (required), `opponent` (optional), `include` (any of
 * market, trends, playoffs, track; default all), `season` (default the
 * current one). Output: per team its record against the market, its
 * trends and its seed; the playoff picture; Mantua's own track record;
 * a summary paragraph; and a `use` line the agent must respect. Read-only.
 */
import { z } from "zod";
import {
  loadCatalog,
  parseInput,
  resolveTeamOrFail,
  type SportsToolsDb,
  type TeamRow,
} from "../sports/agent-sports-tools.ts";
import { seasonYearOf } from "../sports/game-snapshot.ts";
import { sanitizeProviderString } from "../sports/public-slate.ts";
import {
  analyzeSeason,
  seedNoteOf,
  type SeasonAnalysis,
  type SeasonRows,
} from "./season-analysis.ts";
import { seasonContextText, teamSeasonProfile, teamSeasonText } from "./season-text.ts";

const SECTIONS = ["market", "trends", "playoffs", "track"] as const;
type Section = (typeof SECTIONS)[number];

const input = z
  .object({
    team: z.string().trim().min(1).max(80),
    opponent: z.string().trim().min(1).max(80).optional(),
    include: z.array(z.enum(SECTIONS)).min(1).max(4).optional(),
    season: z.number().int().min(2020).max(2100).optional(),
  })
  .strict();

export interface SeasonToolDeps {
  catalog: Pick<SportsToolsDb, "listLeagues" | "listTeams">;
  rows: (season: number) => Promise<SeasonRows>;
}

/** What the agent may and may not do with the result. */
export const SEASON_USE =
  "Past games, not a forecast, and never a pick: the closing prices already reflect most of this. Quote each figure with its games and label; 'too few to judge' and 'within the noise' mean no conclusion. Use it to choose what to research or monitor.";

function profileOf(a: SeasonAnalysis, t: TeamRow, sections: ReadonlySet<Section>) {
  const p = teamSeasonProfile(
    sanitizeProviderString(t.name),
    t.key,
    a.games,
    seedNoteOf(a.picture, t.key),
  );
  return {
    name: p.team,
    key: p.teamKey,
    ...(sections.has("market") ? { vsMarket: p.vsMarket } : {}),
    ...(sections.has("trends") ? { trends: p.trends } : {}),
    ...(sections.has("playoffs") ? { seed: p.seed } : {}),
    ...(sections.has("track")
      ? { track: a.track.byTeam.find((x) => x.teamKey === t.key) ?? null }
      : {}),
    profile: p,
  };
}

/**
 * @param deps the team catalog and the season's stored rows
 * @param raw the tool input
 * @param now the time of the call
 */
export async function seasonAnalysisTool(
  deps: SeasonToolDeps,
  raw: unknown,
  now: Date,
): Promise<Record<string, unknown>> {
  const i = parseInput(input, raw, "mantua_season_analysis");
  const catalog = await loadCatalog(deps.catalog);
  const team = resolveTeamOrFail(catalog, i.team, "nfl");
  if (!team.ok) return team.error;
  const opponent = i.opponent ? resolveTeamOrFail(catalog, i.opponent, "nfl") : null;
  if (opponent && !opponent.ok) return opponent.error;
  const season = i.season ?? seasonYearOf(now);
  const sections = new Set<Section>(i.include ?? SECTIONS);
  const a = analyzeSeason(season, await deps.rows(season), now.getTime());
  const { profile: tp, ...teamOut } = profileOf(a, team.team, sections);
  const opp = opponent ? profileOf(a, opponent.team, sections) : null;
  return {
    status: "ok",
    season,
    asOf: now.toISOString(),
    finishedGames: a.games.length,
    use: SEASON_USE,
    team: teamOut,
    ...(opp ? { opponent: (({ profile: _p, ...rest }) => rest)(opp) } : {}),
    summary: opp ? seasonContextText(tp, opp.profile) : teamSeasonText(tp),
    ...(sections.has("playoffs") ? { playoffs: a.picture } : {}),
    ...(sections.has("track")
      ? { track: { overall: a.track.overall, byBand: a.track.byBand } }
      : {}),
  };
}
