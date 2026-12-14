/**
 * 039 — S-011..S-020: the agent's sports-data tool suite.
 *
 * Every function here answers from the CANONICAL Mantua database (the rows
 * the ingest workers maintain in `db/schema/markets.ts`) — never from a
 * provider per-request. The agent's sports knowledge is these tables.
 *
 * Two rules shape every result:
 *
 *  1. **Honesty.** Empty-because-no-data (ingestion pending) and
 *     empty-because-no-match are different answers and both are structured:
 *     `status: "unavailable"` with a reason like "not yet ingested" for the
 *     former, `status: "not_found"` for the latter. A field the schema does
 *     not store (live period/clock/possession, play-by-play, detailed stats)
 *     is reported absent with a reason — never invented. The provider wave
 *     that fills these lands in parallel (B3), so "unavailable" is a
 *     temporary truth, not an error.
 *
 *  2. **Never guess silently.** Team and player lookups fuzzy-match against
 *     canonical rows; an ambiguous query returns `status: "ambiguous"` with
 *     `didYouMean` candidates for the agent to relay, never a silent pick.
 *
 * The DB access runs through the narrow `SportsToolsDb` seam so the suite is
 * unit-testable without a live database (the repo's stub-env test rule):
 * `makeSportsToolsDb(db)` is the drizzle implementation; tests provide an
 * in-memory one over fixture rows.
 *
 * All tools are read-only — per 030's rule they write no audit rows (they
 * are deliberately absent from agent-chat's MUTATING_TOOL_ACTIONS map).
 */

import type { GameWeather, WeatherGame } from "../weather/game-weather.ts";
import { EDGE_NOTE, mantuaScore, scoreServing } from "../lifecycle/score-model.ts";
import { serve } from "../lifecycle/serving.ts";
import { NO_ESTIMATE_EDGE, servedAnalysis } from "../lifecycle/served-analysis.ts";
import { currentForecast, STORE_SERVED, type ServingRow } from "../lifecycle/serving-forecast.ts";
import type { ModelRef } from "../lifecycle/types.ts";
import { INITIAL_SERVING, type Serving } from "../lifecycle/slot-read.ts";
import type { ForecastSink } from "../forecast/forecast-sink.ts";
import { z } from "zod";
import { and, asc, count, desc, eq, gte, isNull, ne, or } from "drizzle-orm";
import { SCHEDULE_COVERAGE } from "../schedule/registry.ts";
import type { DB } from "../../db/client.ts";
import {
  analyzeSide,
  EDGE_THRESHOLD_BPS,
  type AnalysisFacts,
  type SideFacts,
} from "../agent/sports-intelligence.ts";
import { easternKickoffLabel, kickoffContext } from "./kickoff-context.ts";
import { matchVenues, type VenueMatches, type VenueSet } from "./prediction-markets.ts";
import {
  headToHeadHistory,
  nickname,
  teamCodeOfKey,
  type LineObservation,
  type LiveMeeting,
} from "./known-facts.ts";
import { passingVolume, regularSeasonFinals, starterQuarterbackId } from "./roster-rules.ts";
import {
  buildGameSnapshot,
  factsOf,
  checkAgainstRoster,
  countedGames,
  dropTwinRows,
  rosterOf,
  seasonKindOf,
  seasonYearOf,
  standingOf,
  type SnapshotBundle,
  type SnapshotTeamInput,
  type SnapshotWarning,
  type StoredPlayer,
  type TeamGame,
} from "./game-snapshot.ts";
import { logger } from "../logger.ts";
import { blendBps, calibrationVersion } from "../forecast/calibration-blend.ts";
import { matchupBrief, priceMoveOverWindow } from "./matchup-brief.ts";
import { env } from "../../env.ts";
import { qualifyEdge, type CalibrationStatus } from "./edge-qualification.ts";
import {
  events,
  gamePlays,
  injuries,
  leagues,
  marketFills,
  marketObservations,
  marketPrices,
  markets,
  players,
  teamRecords,
  teams,
} from "../../db/schema/index.ts";
import { playerSeasonStats, teamSeasonStats, type StatMap } from "./history.ts";
import { matchupSeasonText, type SeasonRows } from "../season/season-analysis.ts";
import { sanitizeProviderString, sanitizeProviderText } from "./public-slate.ts";

// ─── Row shapes (the columns this suite reads) ──────────────────────────────

/** Task 082 — the calibrated display weight, or null when the flag is unset. */
const calibratedWeight: number | null =
  env.CALIBRATED_FORECAST_WEIGHT === undefined ? null : Number(env.CALIBRATED_FORECAST_WEIGHT);

export interface LeagueRow {
  id: string;
  slug: string;
  name: string;
}

export interface TeamRow {
  id: string;
  leagueId: string;
  key: string;
  name: string;
  shortName: string | null;
  abbreviation: string | null;
}

export interface PlayerRow {
  id: string;
  leagueId: string;
  teamId: string | null;
  name: string;
  position: string | null;
  jerseyNumber: number | null;
  status: string;
  /** Task 084 — the provider's per-season stat map, for starter detection. */
  seasonStats?: unknown;
  /** When the roster sync last wrote the row: a row the team's latest sync
   *  did not touch is a player who has left (game-snapshot.ts). */
  updatedAt?: Date | null;
}

export interface OpenInjuryRow {
  id: string;
  playerId: string;
  teamId: string | null;
  status: string;
  description: string | null;
  reportedAt: Date;
  providerUpdatedAt: Date | null;
  playerName: string | null;
  position: string | null;
  /** The team the player's own row is on now. It differs from `teamId`
   *  when the report was opened before a trade or a release. */
  playerTeamId?: string | null;
}

export interface EventRow {
  id: string;
  leagueId: string;
  providerEventId: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamKey: string | null;
  awayTeamKey: string | null;
  homeTeamId: string | null;
  awayTeamId: string | null;
  startsAt: Date;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  /** The sportsbook-implied home win probability the feed carried, bps. */
  homeWinProbabilityBps?: number | null;
  /** Task 084 — preseason | regular | postseason | null (feed did not say). */
  seasonType?: string | null;
  /** The feed's venue (weather reader); null or absent on older rows. */
  venueName?: string | null;
  venueIndoor?: boolean | null;
  neutralSite?: boolean | null;
  /** The feed's box score for both teams (migration 0060); null or absent
   *  until a live tick has read the game. Read as unknown, never trusted. */
  teamTotals?: unknown;
  /** Task 118 — when the ingest worker last saw this event: the time the
   *  stored score is as of. Null or absent on rows never polled. */
  lastPolledAt?: Date | null;
}

export interface MarketRow {
  marketId: string;
  eventId: string;
  marketType: string;
  outcomeIndex: number;
  state: string;
  poolId: string | null;
  openingProbability: string | null;
}

export interface MarketPriceRow {
  impliedProbability: string;
  source: string;
  liquidityRaw: string | null;
  capturedAt: Date;
}

export interface MarketFillRow {
  direction: string;
  tokensRaw: string;
  usdcRaw: string;
  createdAt: Date;
}

/** One ingested play (task 041 — `game_plays`). */
export interface GamePlayRow {
  sequence: number;
  period: number | null;
  clock: string | null;
  playType: string | null;
  description: string | null;
  teamKey: string | null;
  scoringPlay: boolean;
  homeScore: number | null;
  awayScore: number | null;
  detail: unknown;
}

/** One standings snapshot line (task 041 — `team_records`). */
export interface TeamRecordRow {
  teamId: string;
  season: string;
  seasonType: string;
  wins: number;
  losses: number;
  ties: number;
  divisionRank: number | null;
  conferenceRank: number | null;
  pointsFor: number | null;
  pointsAgainst: number | null;
  streak: string | null;
  homeRecord: string | null;
  awayRecord: string | null;
  stats: unknown;
  updatedAt: Date;
}

/**
 * The narrow read seam over the canonical DB. Each method is a thin, dumb
 * fetch — windowing, matching, aggregation, and the honesty envelope all
 * live in the tool functions so they are covered by unit tests.
 */
export interface SportsToolsDb {
  /** Goal 4 — the deployed model version's scored track record on the
   *  ledger, for the edge gate. Optional: fakes and the reconstruction omit it. */
  calibrationStatus?(): Promise<CalibrationStatus | null>;
  /** Task 010 — what the NFL win-probability slot serves (production model or market consensus). Optional: fakes omit it and get the committed initial state. */
  productionSlot?(): Promise<Serving>;
  /** Beta iteration 5 — the Mantua score model's registered version, or null
   *  while the owner's switch is off (lifecycle/score-model.ts). Optional:
   *  fakes omit it and the slot's own answer is shown. */
  scoreModel?(): Promise<ModelRef | null>;
  listLeagues(): Promise<LeagueRow[]>;
  listTeams(): Promise<TeamRow[]>;
  listPlayers(): Promise<PlayerRow[]>;
  /** Events where `team` is either side (id, key, or stored-name link), newest first. */
  listEventsForTeam(team: TeamRow, limit: number): Promise<EventRow[]>;
  listEventsForLeague(leagueId: string, limit: number): Promise<EventRow[]>;
  getEventByProviderEventId(providerEventId: string): Promise<EventRow | null>;
  hasAnyEvents(): Promise<boolean>;
  listOpenInjuriesForTeam(teamId: string): Promise<OpenInjuryRow[]>;
  listOpenInjuriesForPlayer(playerId: string): Promise<OpenInjuryRow[]>;
  hasAnyInjuries(): Promise<boolean>;
  listMarketsForEvent(eventId: string): Promise<MarketRow[]>;
  getMarket(marketId: string): Promise<MarketRow | null>;
  /** Price captures, newest first. */
  listMarketPrices(marketId: string, limit: number): Promise<MarketPriceRow[]>;
  listMarketFillsSince(marketId: string, since: Date): Promise<MarketFillRow[]>;
  // ── task 041: the 038 tables, now ingested ──
  /** Ingested plays for one game, newest first (desc sequence), from ONE
   *  provider's log: two providers number the same plays differently, so
   *  mixing them would list every play twice. */
  listPlaysForEvent(eventId: string, limit: number): Promise<GamePlayRow[]>;
  listTeamRecordsForTeam(teamId: string): Promise<TeamRecordRow[]>;
  listTeamRecordsForLeague(leagueId: string): Promise<TeamRecordRow[]>;
  /** The `players.season_stats` jsonb for one player (null when unset). */
  getPlayerSeasonStats(playerId: string): Promise<unknown>;
  /** The stored current forecast of a store-served production model for one
   *  game (lifecycle/serving-forecast.ts). Optional: fakes omit it and the
   *  market consensus is served, saying why. */
  servingForecast?(ref: ModelRef, providerEventId: string): Promise<ServingRow | null>;
  /** Every recorded sportsbook line for one game (Task 081's observations),
   *  oldest first. Optional: fakes omit it and the brief says none is on record. */
  listLineObservations?(providerEventId: string): Promise<LineObservation[]>;
}

/** Production implementation over the drizzle client. */
export function makeSportsToolsDb(db: DB): SportsToolsDb {
  const eventCols = {
    id: events.id,
    leagueId: events.leagueId,
    providerEventId: events.providerEventId,
    homeTeam: events.homeTeam,
    awayTeam: events.awayTeam,
    homeTeamKey: events.homeTeamKey,
    awayTeamKey: events.awayTeamKey,
    homeTeamId: events.homeTeamId,
    awayTeamId: events.awayTeamId,
    startsAt: events.startsAt,
    status: events.status,
    homeScore: events.homeScore,
    awayScore: events.awayScore,
    homeWinProbabilityBps: events.homeWinProbabilityBps,
    seasonType: events.seasonType,
    venueName: events.venueName,
    venueIndoor: events.venueIndoor,
    teamTotals: events.teamTotals,
    neutralSite: events.neutralSite,
    lastPolledAt: events.lastPolledAt,
  };
  const injuryCols = {
    id: injuries.id,
    playerId: injuries.playerId,
    teamId: injuries.teamId,
    status: injuries.status,
    description: injuries.description,
    reportedAt: injuries.reportedAt,
    providerUpdatedAt: injuries.providerUpdatedAt,
    playerName: players.name,
    position: players.position,
    playerTeamId: players.teamId,
  };
  const marketCols = {
    marketId: markets.marketId,
    eventId: markets.eventId,
    marketType: markets.marketType,
    outcomeIndex: markets.outcomeIndex,
    state: markets.state,
    poolId: markets.poolId,
    openingProbability: markets.openingProbability,
  };
  const teamRecordCols = {
    teamId: teamRecords.teamId,
    season: teamRecords.season,
    seasonType: teamRecords.seasonType,
    wins: teamRecords.wins,
    losses: teamRecords.losses,
    ties: teamRecords.ties,
    divisionRank: teamRecords.divisionRank,
    conferenceRank: teamRecords.conferenceRank,
    pointsFor: teamRecords.pointsFor,
    pointsAgainst: teamRecords.pointsAgainst,
    streak: teamRecords.streak,
    homeRecord: teamRecords.homeRecord,
    awayRecord: teamRecords.awayRecord,
    stats: teamRecords.stats,
    updatedAt: teamRecords.updatedAt,
  };
  return {
    async servingForecast(ref, providerEventId) {
      const { readServingForecast } = await import("../lifecycle/serving-store.ts");
      return readServingForecast(db, ref, providerEventId);
    },
    async productionSlot() {
      const { productionSlotReader } = await import("../lifecycle/slot-db.ts");
      return productionSlotReader(db)();
    },
    async scoreModel() {
      if (env.MANTUA_SCORE !== "1") return null;
      const { readScoreModel } = await import("../lifecycle/slot-db.ts");
      return readScoreModel(db);
    },
    async calibrationStatus() {
      // Loaded late: agent-chat owns the model version and imports this module.
      const [
        { forecastModelVersion },
        { readScoredRecords },
        { scoreRecords },
        { EVALUATION_SOURCES },
      ] = await Promise.all([
        import("../agent-chat.ts"),
        import("../forecast/calibration-read.ts"),
        import("../forecast/scoring.ts"),
        import("../forecast/team-strength/shadow-report.ts"),
      ]);
      const modelVersion = forecastModelVersion();
      // Task 103 — the scheduled checkpoint rows are evaluation rows; they
      // never count toward the edge qualifier's calibration gate.
      const records = (await readScoredRecords(db)).filter(
        (r) => r.modelVersion === modelVersion && !EVALUATION_SOURCES.has(r.source),
      );
      const m = scoreRecords(records);
      return {
        modelVersion,
        settled: m.agent.n,
        agentBrier: m.agent.brier,
        referenceBrier: m.reference.brier,
      };
    },
    // Schedule-only leagues (lib/schedule) have games stored and nothing
    // else: no model, no line, no market. The three reads below leave them
    // out, so every tool answers for them as it did before their games
    // were stored (unknown league, unknown team, unknown game).
    async listLeagues() {
      return db
        .select({ id: leagues.id, slug: leagues.slug, name: leagues.name })
        .from(leagues)
        .where(ne(leagues.coverage, SCHEDULE_COVERAGE));
    },
    async listTeams() {
      return db
        .select({
          id: teams.id,
          leagueId: teams.leagueId,
          key: teams.key,
          name: teams.name,
          shortName: teams.shortName,
          abbreviation: teams.abbreviation,
        })
        .from(teams)
        .innerJoin(leagues, eq(teams.leagueId, leagues.id))
        .where(ne(leagues.coverage, SCHEDULE_COVERAGE))
        .limit(1000);
    },
    async listPlayers() {
      return db
        .select({
          id: players.id,
          leagueId: players.leagueId,
          teamId: players.teamId,
          name: players.name,
          position: players.position,
          jerseyNumber: players.jerseyNumber,
          status: players.status,
          seasonStats: players.seasonStats,
          updatedAt: players.updatedAt,
        })
        .from(players)
        .limit(5000);
    },
    async listEventsForTeam(team, limit) {
      return db
        .select(eventCols)
        .from(events)
        .where(
          or(
            eq(events.homeTeamId, team.id),
            eq(events.awayTeamId, team.id),
            eq(events.homeTeamKey, team.key),
            eq(events.awayTeamKey, team.key),
            eq(events.homeTeam, team.name),
            eq(events.awayTeam, team.name),
          ),
        )
        .orderBy(desc(events.startsAt))
        .limit(limit);
    },
    async listEventsForLeague(leagueId, limit) {
      return db
        .select(eventCols)
        .from(events)
        .where(eq(events.leagueId, leagueId))
        .orderBy(desc(events.startsAt))
        .limit(limit);
    },
    async getEventByProviderEventId(providerEventId) {
      const rows = await db
        .select(eventCols)
        .from(events)
        .innerJoin(leagues, eq(events.leagueId, leagues.id))
        .where(
          and(eq(events.providerEventId, providerEventId), ne(leagues.coverage, SCHEDULE_COVERAGE)),
        )
        .limit(1);
      return rows.at(0) ?? null;
    },
    async hasAnyEvents() {
      const rows = await db.select({ id: events.id }).from(events).limit(1);
      return rows.length > 0;
    },
    async listLineObservations(providerEventId) {
      return db
        .select({
          observedAt: marketObservations.observedAt,
          homeImpliedBps: marketObservations.homeImpliedBps,
          sportsbook: marketObservations.sportsbook,
          rawHomeOdds: marketObservations.rawHomeOdds,
          rawAwayOdds: marketObservations.rawAwayOdds,
          spread: marketObservations.spread,
        })
        .from(marketObservations)
        .where(eq(marketObservations.providerEventId, providerEventId))
        .orderBy(asc(marketObservations.observedAt))
        .limit(500);
    },
    async listOpenInjuriesForTeam(teamId) {
      return db
        .select(injuryCols)
        .from(injuries)
        .leftJoin(players, eq(injuries.playerId, players.id))
        .where(and(eq(injuries.teamId, teamId), isNull(injuries.resolvedAt)))
        .orderBy(desc(injuries.reportedAt));
    },
    async listOpenInjuriesForPlayer(playerId) {
      return db
        .select(injuryCols)
        .from(injuries)
        .leftJoin(players, eq(injuries.playerId, players.id))
        .where(and(eq(injuries.playerId, playerId), isNull(injuries.resolvedAt)))
        .orderBy(desc(injuries.reportedAt));
    },
    async hasAnyInjuries() {
      const rows = await db.select({ id: injuries.id }).from(injuries).limit(1);
      return rows.length > 0;
    },
    async listMarketsForEvent(eventId) {
      return db.select(marketCols).from(markets).where(eq(markets.eventId, eventId));
    },
    async getMarket(marketId) {
      const rows = await db
        .select(marketCols)
        .from(markets)
        .where(eq(markets.marketId, marketId))
        .limit(1);
      return rows.at(0) ?? null;
    },
    async listMarketPrices(marketId, limit) {
      return db
        .select({
          impliedProbability: marketPrices.impliedProbability,
          source: marketPrices.source,
          liquidityRaw: marketPrices.liquidityRaw,
          capturedAt: marketPrices.capturedAt,
        })
        .from(marketPrices)
        .where(eq(marketPrices.marketId, marketId))
        .orderBy(desc(marketPrices.capturedAt))
        .limit(limit);
    },
    async listMarketFillsSince(marketId, since) {
      return db
        .select({
          direction: marketFills.direction,
          tokensRaw: marketFills.tokensRaw,
          usdcRaw: marketFills.usdcRaw,
          createdAt: marketFills.createdAt,
        })
        .from(marketFills)
        .where(and(eq(marketFills.marketId, marketId), gte(marketFills.createdAt, since)))
        .orderBy(desc(marketFills.createdAt));
    },
    async listPlaysForEvent(eventId, limit) {
      // The live tick (ESPN on a trial key) and the daily sync (Sportradar)
      // can both log the same game; serve the fuller of the two logs.
      const fullest = await db
        .select({ provider: gamePlays.provider, plays: count() })
        .from(gamePlays)
        .where(eq(gamePlays.eventId, eventId))
        .groupBy(gamePlays.provider)
        .orderBy(desc(count()), asc(gamePlays.provider))
        .limit(1);
      const provider = fullest.at(0)?.provider;
      if (provider === undefined) return [];
      return db
        .select({
          sequence: gamePlays.sequence,
          period: gamePlays.period,
          clock: gamePlays.clock,
          playType: gamePlays.playType,
          description: gamePlays.description,
          teamKey: gamePlays.teamKey,
          scoringPlay: gamePlays.scoringPlay,
          homeScore: gamePlays.homeScore,
          awayScore: gamePlays.awayScore,
          detail: gamePlays.detail,
        })
        .from(gamePlays)
        .where(and(eq(gamePlays.eventId, eventId), eq(gamePlays.provider, provider)))
        .orderBy(desc(gamePlays.sequence))
        .limit(limit);
    },
    async listTeamRecordsForTeam(teamId) {
      return db
        .select(teamRecordCols)
        .from(teamRecords)
        .where(eq(teamRecords.teamId, teamId))
        .orderBy(desc(teamRecords.season));
    },
    async listTeamRecordsForLeague(leagueId) {
      return db
        .select(teamRecordCols)
        .from(teamRecords)
        .innerJoin(teams, eq(teamRecords.teamId, teams.id))
        .where(eq(teams.leagueId, leagueId))
        .orderBy(desc(teamRecords.season));
    },
    async getPlayerSeasonStats(playerId) {
      const rows = await db
        .select({ seasonStats: players.seasonStats })
        .from(players)
        .where(eq(players.id, playerId))
        .limit(1);
      return rows.at(0)?.seasonStats ?? null;
    },
  };
}

// ─── Input validation ───────────────────────────────────────────────────────

const nameQuery = z.string().min(1).max(80);
const leagueQuery = z.string().min(1).max(32).optional();
const providerEventIdSchema = z
  .string()
  .regex(/^[\w-]{1,64}$/, "providerEventId must be a provider event id (alphanumeric)");
const marketIdSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, "marketId must be the 0x-prefixed 66-char market id");

const getGameInput = z
  .object({
    team: nameQuery,
    league: leagueQuery,
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
      .optional(),
    windowDays: z.number().int().min(1).max(14).optional(),
  })
  .strict();

const gameRefInput = z
  .object({
    team: nameQuery.optional(),
    league: leagueQuery,
    providerEventId: providerEventIdSchema.optional(),
  })
  .strict();

const teamInput = z.object({ team: nameQuery, league: leagueQuery }).strict();

const playerStatsInput = z
  .object({
    player: nameQuery,
    team: nameQuery.optional(),
    league: leagueQuery,
    season: z.string().min(1).max(16).optional(),
  })
  .strict();

const injuryInput = z
  .object({
    player: nameQuery.optional(),
    team: nameQuery.optional(),
    league: leagueQuery,
  })
  .strict();

const recentGamesInput = z
  .object({
    team: nameQuery,
    league: leagueQuery,
    limit: z.number().int().min(1).max(20).optional(),
  })
  .strict();

const headToHeadInput = z
  .object({
    teamA: nameQuery,
    teamB: nameQuery,
    league: leagueQuery,
    limit: z.number().int().min(1).max(20).optional(),
  })
  .strict();

const standingsInput = z.object({ league: leagueQuery }).strict();

const marketIdInput = z.object({ marketId: marketIdSchema }).strict();

const marketHistoryInput = z
  .object({ marketId: marketIdSchema, limit: z.number().int().min(1).max(500).optional() })
  .strict();

const marketVolumeInput = z
  .object({ marketId: marketIdSchema, windowHours: z.number().int().min(1).max(720).optional() })
  .strict();

export function parseInput<S extends z.ZodType>(
  schema: S,
  raw: unknown,
  tool: string,
): z.output<S> {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
      .join("; ");
    throw new Error(`${tool}: invalid input — ${detail}`);
  }
  return parsed.data;
}

// ─── Fuzzy resolution (teams, players, leagues) ─────────────────────────────

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const clean = sanitizeProviderString;

/** Match score: 3 exact field, 2 whole-word hit in the name, 1 substring. */
function matchScore(query: string, fields: (string | null)[]): number {
  const q = normalize(query);
  if (q.length === 0) return 0;
  const normed = fields.filter((f): f is string => f !== null && f.length > 0).map(normalize);
  if (normed.some((f) => f === q)) return 3;
  for (const f of normed) {
    const words = f.split(" ");
    const qWords = q.split(" ");
    if (qWords.every((w) => words.includes(w))) return 2;
  }
  if (normed.some((f) => (q.length >= 3 && f.includes(q)) || (f.length >= 3 && q.includes(f)))) {
    return 1;
  }
  return 0;
}

type Resolution<T> =
  | { kind: "resolved"; row: T }
  | { kind: "ambiguous"; candidates: T[] }
  | { kind: "not_found"; suggestions: T[] }
  | { kind: "empty" };

function resolveByScore<T>(
  rows: T[],
  query: string,
  idOf: (row: T) => string,
  fieldsOf: (row: T) => (string | null)[],
): Resolution<T> {
  if (rows.length === 0) return { kind: "empty" };
  // Exact row-id lookups short-circuit (ids are unique); everything else —
  // including exact NAME hits, which can collide — goes through scoring so a
  // collision surfaces as ambiguous instead of a silent first-row pick.
  const idMatch = rows.find((r) => idOf(r) === query);
  if (idMatch) return { kind: "resolved", row: idMatch };
  let best = 0;
  const scored = rows.map((row) => {
    const score = matchScore(query, fieldsOf(row));
    if (score > best) best = score;
    return { row, score };
  });
  if (best === 0) {
    return { kind: "not_found", suggestions: rows.slice(0, 5) };
  }
  const winners = scored.filter((s) => s.score === best).map((s) => s.row);
  const first = winners.at(0);
  if (winners.length === 1 && first !== undefined) return { kind: "resolved", row: first };
  return { kind: "ambiguous", candidates: winners.slice(0, 5) };
}

export interface Catalog {
  leagues: LeagueRow[];
  teams: TeamRow[];
}

export async function loadCatalog(
  dbx: Pick<SportsToolsDb, "listLeagues" | "listTeams">,
): Promise<Catalog> {
  const [leagueRows, teamRows] = await Promise.all([dbx.listLeagues(), dbx.listTeams()]);
  return { leagues: leagueRows, teams: teamRows };
}

function leagueSlugOf(catalog: Catalog, leagueId: string): string | null {
  return catalog.leagues.find((l) => l.id === leagueId)?.slug ?? null;
}

function teamSummary(
  catalog: Catalog,
  t: TeamRow,
): { name: string; key: string; league: string | null } {
  return { name: clean(t.name), key: clean(t.key), league: leagueSlugOf(catalog, t.leagueId) };
}

/**
 * League filter: an unknown league slug is a not_found (with the known
 * slugs), never a silent "no filter".
 */
function filterLeague(
  catalog: Catalog,
  leagueSlug: string | undefined,
): { ok: true; leagueIds: string[] | null } | { ok: false; error: LeagueNotFound } {
  if (leagueSlug === undefined) return { ok: true, leagueIds: null };
  const hit = catalog.leagues.find((l) => normalize(l.slug) === normalize(leagueSlug));
  if (!hit) {
    return {
      ok: false,
      error: {
        status: "not_found",
        note: `Unknown league "${clean(leagueSlug)}".`,
        knownLeagues: catalog.leagues.map((l) => clean(l.slug)),
      },
    };
  }
  return { ok: true, leagueIds: [hit.id] };
}

type LeagueNotFound = {
  status: "not_found";
  note: string;
  knownLeagues: string[];
};

type TeamLookupFailure =
  | { status: "unavailable"; reason: string }
  | {
      status: "not_found";
      note: string;
      suggestions: { name: string; key: string; league: string | null }[];
      knownLeagues?: string[];
    }
  | {
      status: "ambiguous";
      note: string;
      didYouMean: { name: string; key: string; league: string | null }[];
    };

export function resolveTeamOrFail(
  catalog: Catalog,
  query: string,
  leagueSlug: string | undefined,
): { ok: true; team: TeamRow } | { ok: false; error: TeamLookupFailure } {
  if (catalog.teams.length === 0) {
    return {
      ok: false,
      error: {
        status: "unavailable",
        reason:
          "not yet ingested — the teams table is empty (the provider ingestion wave has not landed)",
      },
    };
  }
  const lf = filterLeague(catalog, leagueSlug);
  if (!lf.ok) {
    return {
      ok: false,
      error: {
        status: "not_found",
        note: lf.error.note,
        suggestions: [],
        knownLeagues: lf.error.knownLeagues,
      },
    };
  }
  const leagueIds = lf.leagueIds;
  const pool = leagueIds
    ? catalog.teams.filter((t) => leagueIds.includes(t.leagueId))
    : catalog.teams;
  const res = resolveByScore(
    pool,
    query,
    (t) => t.id,
    (t) => [t.key, t.name, t.shortName, t.abbreviation],
  );
  switch (res.kind) {
    case "resolved":
      return { ok: true, team: res.row };
    case "ambiguous":
      return {
        ok: false,
        error: {
          status: "ambiguous",
          note: `"${clean(query)}" matches more than one team — did you mean one of these? Ask the user, never guess.`,
          didYouMean: res.candidates.map((t) => teamSummary(catalog, t)),
        },
      };
    case "not_found":
    case "empty":
      return {
        ok: false,
        error: {
          status: "not_found",
          note: `No team matching "${clean(query)}" in the canonical database.`,
          suggestions: (res.kind === "not_found" ? res.suggestions : []).map((t) =>
            teamSummary(catalog, t),
          ),
        },
      };
  }
}

// ─── Serializers ────────────────────────────────────────────────────────────

type PublicGame = {
  eventId: string;
  providerEventId: string;
  league: string | null;
  startsAt: string;
  /** Task 111 — the kickoff on the NFL's Eastern clock; quote this, never convert startsAt. */
  kickoffEastern: string;
  status: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number | null;
  awayScore: number | null;
  /** preseason | regular | postseason: the feed's statement, else the NFL
   *  calendar (game-snapshot.ts). A preseason game is never evidence. */
  seasonType: string;
};

function publicGame(catalog: Catalog, e: EventRow): PublicGame {
  return {
    eventId: e.id,
    providerEventId: clean(e.providerEventId),
    league: leagueSlugOf(catalog, e.leagueId),
    startsAt: e.startsAt.toISOString(),
    kickoffEastern: easternKickoffLabel(e.startsAt),
    status: e.status,
    homeTeam: clean(e.homeTeam),
    awayTeam: clean(e.awayTeam),
    homeScore: e.homeScore,
    awayScore: e.awayScore,
    seasonType: seasonKindOf(e, leagueSlugOf(catalog, e.leagueId)),
  };
}

/** Box-score lines the agent is given, by the feed's stat name. */
const TEAM_TOTAL_FIELDS: readonly (readonly [string, string])[] = [
  ["firstDowns", "firstDowns"],
  ["firstDownsPassing", "firstDownsPassing"],
  ["firstDownsRushing", "firstDownsRushing"],
  ["firstDownsPenalty", "firstDownsPenalty"],
  ["possessionTime", "timeOfPossession"],
  ["totalYards", "totalYards"],
  ["totalOffensivePlays", "offensivePlays"],
  ["yardsPerPlay", "yardsPerPlay"],
  ["netPassingYards", "netPassingYards"],
  ["completionAttempts", "completionsAttempts"],
  ["rushingYards", "rushingYards"],
  ["rushingAttempts", "rushingAttempts"],
  ["thirdDownEff", "thirdDowns"],
  ["fourthDownEff", "fourthDowns"],
  ["redZoneAttempts", "redZone"],
  ["sacksYardsLost", "sacksYardsLost"],
  ["totalPenaltiesYards", "penaltiesYards"],
  ["turnovers", "turnovers"],
  ["totalDrives", "drives"],
];

/**
 * Both teams' totals for the game so far, as the feed displays them
 * ("7:01", "1-3"), or null when none is stored. They cover the whole game to
 * the moment they were read, never one quarter.
 * @param e the event row
 */
export function publicTeamTotals(e: EventRow): Record<string, unknown> | null {
  const stored =
    typeof e.teamTotals === "object" && e.teamTotals !== null
      ? (e.teamTotals as Record<string, unknown>)
      : null;
  if (!stored) return null;
  const side = (raw: unknown, team: string): Record<string, string> | null => {
    if (typeof raw !== "object" || raw === null) return null;
    const lines = raw as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [from, to] of TEAM_TOTAL_FIELDS) {
      const value = lines[from];
      if (typeof value === "string" && value.trim() !== "") out[to] = clean(value);
    }
    return Object.keys(out).length === 0 ? null : { team: clean(team), ...out };
  };
  const home = side(stored["home"], e.homeTeam);
  const away = side(stored["away"], e.awayTeam);
  if (!home && !away) return null;
  const fetchedAt = stored["fetchedAt"];
  return {
    covers: "the whole game up to asOf, not a single quarter",
    asOf:
      typeof fetchedAt === "number" && Number.isFinite(fetchedAt)
        ? new Date(fetchedAt).toISOString()
        : null,
    home,
    away,
  };
}

function sideOf(e: EventRow, team: TeamRow): "home" | "away" | null {
  if (e.homeTeamId === team.id || (e.homeTeamKey !== null && e.homeTeamKey === team.key))
    return "home";
  if (e.awayTeamId === team.id || (e.awayTeamKey !== null && e.awayTeamKey === team.key))
    return "away";
  if (normalize(e.homeTeam) === normalize(team.name)) return "home";
  if (normalize(e.awayTeam) === normalize(team.name)) return "away";
  return null;
}

function opponentOf(e: EventRow, side: "home" | "away"): { name: string; key: string | null } {
  return side === "home"
    ? { name: clean(e.awayTeam), key: e.awayTeamKey === null ? null : clean(e.awayTeamKey) }
    : { name: clean(e.homeTeam), key: e.homeTeamKey === null ? null : clean(e.homeTeamKey) };
}

function publicMarket(e: EventRow, m: MarketRow): Record<string, unknown> {
  const side = m.outcomeIndex === 0 ? e.homeTeam : e.awayTeam;
  return {
    marketId: m.marketId,
    marketType: m.marketType,
    outcomeIndex: m.outcomeIndex,
    outcomeLabel: `${clean(side)} to win`,
    state: m.state,
    poolDeployed: m.poolId !== null,
    openingProbability: m.openingProbability === null ? null : Number(m.openingProbability),
  };
}

const NOT_YET_INGESTED = "not yet ingested";

function isFinal(e: EventRow): boolean {
  return e.status === "final" && e.homeScore !== null && e.awayScore !== null;
}

// ─── team_records helpers (task 041) ────────────────────────────────────────

/** Typed stat aggregates off a record row's jsonb (history.ts reader). */
function recordStats(row: TeamRecordRow): StatMap | null {
  return teamSeasonStats(row.stats);
}

/**
 * The snapshot a "current record/standings" question means: the latest
 * season on file, preferring the regular-season snapshot when several
 * season types exist for it.
 */
function pickLatestSeason(
  rows: readonly TeamRecordRow[],
): { season: string; seasonType: string } | null {
  if (rows.length === 0) return null;
  const season = rows.reduce((max, r) => (r.season > max ? r.season : max), rows[0].season);
  const ofSeason = rows.filter((r) => r.season === season);
  const seasonType = ofSeason.some((r) => r.seasonType === "regular")
    ? "regular"
    : ofSeason[0].seasonType;
  return { season, seasonType };
}

function publicTeamRecord(row: TeamRecordRow): Record<string, unknown> {
  return {
    season: clean(row.season),
    seasonType: clean(row.seasonType),
    wins: row.wins,
    losses: row.losses,
    ties: row.ties,
    divisionRank: row.divisionRank,
    conferenceRank: row.conferenceRank,
    pointsFor: row.pointsFor,
    pointsAgainst: row.pointsAgainst,
    streak: row.streak === null ? null : clean(row.streak),
    homeRecord: row.homeRecord === null ? null : clean(row.homeRecord),
    awayRecord: row.awayRecord === null ? null : clean(row.awayRecord),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// ─── One snapshot per game (game-snapshot.ts) ───────────────────────────────

/** What the reads that name players need beyond the database. */
export interface RosterDeps {
  /** A team's current roster by canonical team code; null when it has none.
   *  Absent in tests and scans: the stored roster is checked instead. */
  roster?: (teamCode: string) => Promise<string[] | null>;
  /** Told of every dropped player and unreadable roster. Default: the log. */
  onValidationWarning?: (w: SnapshotWarning) => void;
}

const LOGGED_WARNINGS: ReadonlySet<SnapshotWarning["code"]> = new Set([
  "player_not_on_roster",
  "roster_unavailable",
  "standings_behind_results",
]);

function reportWarnings(
  warnings: readonly SnapshotWarning[],
  context: Record<string, unknown>,
  deps: RosterDeps,
): void {
  for (const w of warnings) {
    if (!LOGGED_WARNINGS.has(w.code)) continue;
    if (deps.onValidationWarning) deps.onValidationWarning(w);
    else logger.warn({ ...context, warning: w }, "game snapshot: validation warning");
  }
}

const storedPlayers = (rows: readonly PlayerRow[]): StoredPlayer[] =>
  rows.map((p) => ({
    teamId: p.teamId,
    name: clean(p.name),
    position: p.position,
    updatedAt: p.updatedAt ?? null,
    passingVolume: passingVolume(p.seasonStats),
  }));

function liveRosterOf(team: TeamRow, deps: RosterDeps): Promise<string[] | null> {
  const code = teamCodeOfKey(team.key);
  return deps.roster && code !== null ? deps.roster(code).catch(() => null) : Promise.resolve(null);
}

/** A team's games from its own side; `other` marks the meetings with that team. */
function teamGamesOf(
  events: readonly EventRow[],
  team: TeamRow,
  other: TeamRow | null,
): TeamGame[] {
  const out: TeamGame[] = [];
  for (const e of events) {
    const side = sideOf(e, team);
    if (side === null) continue;
    out.push({
      providerEventId: e.providerEventId,
      startsAt: e.startsAt,
      status: e.status,
      seasonType: e.seasonType ?? null,
      teamAtHome: side === "home",
      opponent: clean(opponentOf(e, side).name),
      teamScore: side === "home" ? e.homeScore : e.awayScore,
      opponentScore: side === "home" ? e.awayScore : e.homeScore,
      againstOther: other !== null && sideOf(e, other) !== null,
    });
  }
  return out;
}

/** Finished games that may be used as evidence: never preseason. */
function evidenceFinals(catalog: Catalog, events: readonly EventRow[]): EventRow[] {
  return dropTwinRows(
    events.filter(
      (e) => isFinal(e) && seasonKindOf(e, leagueSlugOf(catalog, e.leagueId)) !== "preseason",
    ),
    // A game stored twice is one game.
    (e) => ({
      atMs: e.startsAt.getTime(),
      pairing: `${nickname(e.awayTeam)}|${nickname(e.homeTeam)}`,
    }),
  );
}

// ─── S-011 get_game ─────────────────────────────────────────────────────────

export async function getGame(
  dbx: SportsToolsDb,
  raw: unknown,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const input = parseInput(getGameInput, raw, "get_game");
  const catalog = await loadCatalog(dbx);
  const resolved = resolveTeamOrFail(catalog, input.team, input.league);
  if (!resolved.ok) return resolved.error;
  const team = resolved.team;

  const teamEvents = await dbx.listEventsForTeam(team, 200);
  if (teamEvents.length === 0) {
    if (!(await dbx.hasAnyEvents())) {
      return {
        status: "unavailable",
        reason: `${NOT_YET_INGESTED} — no events in the canonical database yet`,
        team: teamSummary(catalog, team),
      };
    }
    return {
      status: "not_found",
      note: `No games recorded for ${clean(team.name)}.`,
      team: teamSummary(catalog, team),
    };
  }

  let candidates: EventRow[];
  let windowNote: string | null = null;
  if (input.date !== undefined) {
    const windowDays = input.windowDays ?? 3;
    const dayStart = new Date(`${input.date}T00:00:00Z`).getTime();
    const from = dayStart - windowDays * 86_400_000;
    const to = dayStart + (windowDays + 1) * 86_400_000;
    candidates = teamEvents.filter(
      (e) => e.startsAt.getTime() >= from && e.startsAt.getTime() < to,
    );
    if (candidates.length === 0) {
      const nearest = [...teamEvents]
        .sort(
          (a, b) =>
            Math.abs(a.startsAt.getTime() - dayStart) - Math.abs(b.startsAt.getTime() - dayStart),
        )
        .at(0);
      return {
        status: "not_found",
        note: `No ${clean(team.name)} game within ${String(windowDays)} days of ${input.date}.`,
        team: teamSummary(catalog, team),
        nearestGame: nearest ? publicGame(catalog, nearest) : null,
      };
    }
    const target = dayStart + 12 * 3_600_000;
    candidates = [...candidates].sort(
      (a, b) => Math.abs(a.startsAt.getTime() - target) - Math.abs(b.startsAt.getTime() - target),
    );
    if (candidates.length > 1) {
      windowNote = `${String(candidates.length)} games in the window; returning the closest to ${input.date}.`;
    }
  } else {
    const live = teamEvents.filter((e) => e.status === "in_progress");
    const upcoming = teamEvents
      .filter((e) => e.status === "scheduled" && e.startsAt.getTime() >= now.getTime())
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    candidates = live.length > 0 ? live : upcoming.length > 0 ? upcoming : teamEvents;
  }

  const event = candidates.at(0);
  if (event === undefined) {
    return { status: "not_found", note: `No game found for ${clean(team.name)}.` };
  }
  const side = sideOf(event, team) ?? "home";
  const eventMarkets = await dbx.listMarketsForEvent(event.id);
  return {
    status: "ok",
    team: teamSummary(catalog, team),
    teamSide: side,
    opponent: opponentOf(event, side),
    game: publicGame(catalog, event),
    markets: eventMarkets.map((m) => publicMarket(event, m)),
    ...(eventMarkets.length === 0
      ? { marketsNote: "no markets recorded for this game yet (created at market-generation time)" }
      : {}),
    ...(windowNote !== null ? { note: windowNote } : {}),
    ...(input.date === undefined
      ? {}
      : {
          otherGamesInWindow: candidates.slice(1, 5).map((e) => publicGame(catalog, e)),
        }),
  };
}

// ─── S-012 get_live_game_state ──────────────────────────────────────────────

export async function getLiveGameState(
  dbx: SportsToolsDb,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = parseInput(gameRefInput, raw, "get_live_game_state");
  if (input.team === undefined && input.providerEventId === undefined) {
    throw new Error("get_live_game_state: provide `team` or `providerEventId`");
  }
  const catalog = await loadCatalog(dbx);

  let event: EventRow;
  if (input.providerEventId !== undefined) {
    const found = await dbx.getEventByProviderEventId(input.providerEventId);
    if (!found) {
      if (!(await dbx.hasAnyEvents())) {
        return {
          status: "unavailable",
          reason: `${NOT_YET_INGESTED} — no events in the canonical database yet`,
        };
      }
      return {
        status: "not_found",
        note: `No event with providerEventId ${clean(input.providerEventId)}.`,
      };
    }
    event = found;
  } else {
    const resolved = resolveTeamOrFail(catalog, input.team ?? "", input.league);
    if (!resolved.ok) return resolved.error;
    const teamEvents = await dbx.listEventsForTeam(resolved.team, 50);
    const live = teamEvents.find((e) => e.status === "in_progress");
    if (!live) {
      const latest = teamEvents.at(0);
      return {
        status: "not_found",
        note: `No ${clean(resolved.team.name)} game is in progress right now.`,
        latestGame: latest ? publicGame(catalog, latest) : null,
      };
    }
    event = live;
  }

  if (event.status !== "in_progress") {
    return {
      status: "not_found",
      note: `That game is not in progress (status: ${event.status}).`,
      game: publicGame(catalog, event),
    };
  }
  // Task 041: period/clock/possession derive from the latest ingested play
  // (game_plays), when the pbp pass has reached this game. Fields the play
  // log cannot support stay null with the reason — never invented.
  const latestPlay = (await dbx.listPlaysForEvent(event.id, 1)).at(0);
  const playDetail =
    latestPlay && typeof latestPlay.detail === "object" && latestPlay.detail !== null
      ? (latestPlay.detail as Record<string, unknown>)
      : {};
  // The ball after the latest play (`possessionAfter`, from the feed's
  // end_situation) beats the possession at its start.
  const possessionRaw =
    typeof playDetail["possessionAfter"] === "string"
      ? playDetail["possessionAfter"]
      : (latestPlay?.teamKey ?? null);

  const period = latestPlay?.period ?? null;
  const clock = latestPlay?.clock ?? null;
  const possession = possessionRaw === null ? null : clean(possessionRaw);

  const fieldsNotStored: Record<string, string> = {};
  const missingReason = latestPlay
    ? "the latest ingested play does not carry this field"
    : `${NOT_YET_INGESTED} — no plays ingested for this game yet`;
  if (period === null) fieldsNotStored["period"] = missingReason;
  if (clock === null) fieldsNotStored["clock"] = missingReason;
  if (possession === null) fieldsNotStored["possession"] = missingReason;

  return {
    status: "ok",
    game: publicGame(catalog, event),
    score: { home: event.homeScore, away: event.awayScore },
    // Task 118 — the stored score is as of the last poll of this event.
    scoreAsOf: event.lastPolledAt ? event.lastPolledAt.toISOString() : null,
    period,
    clock: clock === null ? null : clean(clock),
    possession,
    ...(latestPlay
      ? { liveStateSource: "derived from the latest ingested play (game_plays)" }
      : {}),
    teamTotals: publicTeamTotals(event),
    ...(Object.keys(fieldsNotStored).length > 0 ? { fieldsNotStored } : {}),
  };
}

// ─── S-013 get_team_stats ───────────────────────────────────────────────────

export async function getTeamStats(
  dbx: SportsToolsDb,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = parseInput(teamInput, raw, "get_team_stats");
  const catalog = await loadCatalog(dbx);
  const resolved = resolveTeamOrFail(catalog, input.team, input.league);
  if (!resolved.ok) return resolved.error;
  const team = resolved.team;

  // Task 041: prefer the ingested standings snapshot (team_records) — the
  // official record with ranks, streak, splits, and the S-007 stat
  // aggregates. The derived-from-events record below remains the fallback.
  const recordRows = await dbx.listTeamRecordsForTeam(team.id);
  const pick = pickLatestSeason(recordRows);
  if (pick !== null) {
    const best = recordRows.find(
      (r) => r.season === pick.season && r.seasonType === pick.seasonType,
    );
    if (best !== undefined) {
      const detailed = recordStats(best);
      return {
        status: "ok",
        team: teamSummary(catalog, team),
        record: publicTeamRecord(best),
        recordSource: "official standings feed (team_records)",
        // Total and per game, from the games of the record above.
        pointDifferential: standingOf([best], null).differential,
        detailedStats:
          detailed !== null
            ? { status: "ok", source: "team_records.stats", stats: detailed }
            : {
                status: "unavailable",
                reason: `${NOT_YET_INGESTED} — the standings feed carried no stat aggregates for this team`,
              },
      };
    }
  }

  // No standings row: this season's regular-season finals on file. Preseason
  // and earlier seasons are never part of a record.
  const counted = countedGames(
    teamGamesOf(await dbx.listEventsForTeam(team, 200), team, null),
    leagueSlugOf(catalog, team.leagueId),
  ).filter((g) => g.seasonKind === "regular");
  const season = counted.reduce((max, g) => Math.max(max, g.season), 0);
  const finals = counted.filter((g) => g.season === season);

  let record: Record<string, unknown> | null = null;
  if (finals.length > 0) {
    let wins = 0;
    let losses = 0;
    let ties = 0;
    let pointsFor = 0;
    let pointsAgainst = 0;
    for (const g of finals) {
      pointsFor += g.teamScore;
      pointsAgainst += g.opponentScore;
      if (g.result === "W") wins += 1;
      else if (g.result === "L") losses += 1;
      else ties += 1;
    }
    record = {
      wins,
      losses,
      ties,
      pointsFor,
      pointsAgainst,
      gamesCounted: finals.length,
      season: String(season),
      seasonType: "regular",
    };
  }

  return {
    status: "ok",
    team: teamSummary(catalog, team),
    derivedRecord: record,
    ...(record === null
      ? {
          derivedRecordNote: `no finished games recorded for this team (${NOT_YET_INGESTED} or season not started)`,
        }
      : {
          derivedRecordNote:
            "derived from this season's finished regular-season games in the canonical database; preseason games are not counted",
        }),
    detailedStats: {
      status: "unavailable",
      reason: `${NOT_YET_INGESTED} — no standings snapshot for this team in team_records yet`,
    },
  };
}

// ─── S-014 get_player_stats ─────────────────────────────────────────────────

interface PlayerContext {
  catalog: Catalog;
  players: PlayerRow[];
}

function playerTeamName(ctx: PlayerContext, p: PlayerRow): string | null {
  if (p.teamId === null) return null;
  const t = ctx.catalog.teams.find((x) => x.id === p.teamId);
  return t ? clean(t.name) : null;
}

function publicPlayer(ctx: PlayerContext, p: PlayerRow): Record<string, unknown> {
  return {
    playerId: p.id,
    name: clean(p.name),
    position: p.position === null ? null : clean(p.position),
    jerseyNumber: p.jerseyNumber,
    rosterStatus: p.status,
    team: playerTeamName(ctx, p),
    league: leagueSlugOf(ctx.catalog, p.leagueId),
  };
}

async function resolvePlayerOrFail(
  dbx: SportsToolsDb,
  catalog: Catalog,
  query: string,
  teamQuery: string | undefined,
  leagueSlug: string | undefined,
): Promise<
  | { ok: true; ctx: PlayerContext; player: PlayerRow }
  | { ok: false; error: Record<string, unknown> }
> {
  const allPlayers = await dbx.listPlayers();
  const ctx: PlayerContext = { catalog, players: allPlayers };
  if (allPlayers.length === 0) {
    return {
      ok: false,
      error: {
        status: "unavailable",
        reason: `${NOT_YET_INGESTED} — the players table is empty (roster ingestion has not landed)`,
      },
    };
  }
  const lf = filterLeague(catalog, leagueSlug);
  if (!lf.ok) return { ok: false, error: lf.error };
  const leagueIds = lf.leagueIds;
  let pool = leagueIds ? allPlayers.filter((p) => leagueIds.includes(p.leagueId)) : allPlayers;
  if (teamQuery !== undefined) {
    const teamRes = resolveTeamOrFail(catalog, teamQuery, leagueSlug);
    if (!teamRes.ok) return { ok: false, error: teamRes.error };
    pool = pool.filter((p) => p.teamId === teamRes.team.id);
  }
  const res = resolveByScore(
    pool,
    query,
    (p) => p.id,
    (p) => [p.name],
  );
  switch (res.kind) {
    case "resolved":
      return { ok: true, ctx, player: res.row };
    case "ambiguous":
      return {
        ok: false,
        error: {
          status: "ambiguous",
          note: `"${clean(query)}" matches more than one player — did you mean one of these? Ask the user, never guess.`,
          didYouMean: res.candidates.map((p) => publicPlayer(ctx, p)),
        },
      };
    case "not_found":
    case "empty":
      return {
        ok: false,
        error: {
          status: "not_found",
          note: `No player matching "${clean(query)}" in the canonical database.`,
        },
      };
  }
}

export async function getPlayerStats(
  dbx: SportsToolsDb,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = parseInput(playerStatsInput, raw, "get_player_stats");
  const catalog = await loadCatalog(dbx);
  const resolved = await resolvePlayerOrFail(dbx, catalog, input.player, input.team, input.league);
  if (!resolved.ok) return resolved.error;

  // Task 041: serve `players.season_stats` when present. No pinned feed
  // writes it yet (the Sportradar seasonal-statistics endpoint costs one
  // call per team and does not fit the trial quota — see the 041 task doc),
  // so the honest empty answer remains the common case.
  const seasonJson = await dbx.getPlayerSeasonStats(resolved.player.id);
  const seasons: Record<string, StatMap> = {};
  if (typeof seasonJson === "object" && seasonJson !== null && !Array.isArray(seasonJson)) {
    for (const label of Object.keys(seasonJson)) {
      if (input.season !== undefined && label !== input.season) continue;
      const stats = playerSeasonStats(seasonJson, label);
      if (stats !== null) seasons[clean(label)] = stats;
    }
  }

  const seasonLabels = Object.keys(seasons);
  return {
    status: "ok",
    player: publicPlayer(resolved.ctx, resolved.player),
    stats:
      seasonLabels.length > 0
        ? { status: "ok", source: "players.season_stats", seasons }
        : {
            status: "unavailable",
            reason:
              input.season !== undefined
                ? `${NOT_YET_INGESTED} — no season_stats entry for season "${clean(input.season)}" for this player`
                : `${NOT_YET_INGESTED} — no season stat line stored for this player`,
          },
  };
}

// ─── S-015 get_player_injury_status ─────────────────────────────────────────

function publicInjury(r: OpenInjuryRow): Record<string, unknown> {
  return {
    player: r.playerName === null ? null : clean(r.playerName),
    position: r.position === null ? null : clean(r.position),
    status: r.status,
    description: r.description === null ? null : clean(r.description),
    reportedAt: r.reportedAt.toISOString(),
    providerUpdatedAt: r.providerUpdatedAt === null ? null : r.providerUpdatedAt.toISOString(),
  };
}

export async function getPlayerInjuryStatus(
  dbx: SportsToolsDb,
  raw: unknown,
  deps: RosterDeps = {},
): Promise<Record<string, unknown>> {
  const input = parseInput(injuryInput, raw, "get_player_injury_status");
  if (input.player === undefined && input.team === undefined) {
    throw new Error("get_player_injury_status: provide `player` or `team`");
  }
  const catalog = await loadCatalog(dbx);

  if (input.player !== undefined) {
    const resolved = await resolvePlayerOrFail(
      dbx,
      catalog,
      input.player,
      input.team,
      input.league,
    );
    if (!resolved.ok) return resolved.error;
    const rows = await dbx.listOpenInjuriesForPlayer(resolved.player.id);
    if (rows.length === 0) {
      const feedEmpty = !(await dbx.hasAnyInjuries());
      return {
        status: "ok",
        player: publicPlayer(resolved.ctx, resolved.player),
        openInjuries: [],
        note: feedEmpty
          ? `no injury rows in the canonical database at all — the injury feed is ${NOT_YET_INGESTED}, so absence here is NOT evidence the player is healthy`
          : "no open injury report — the player is not currently listed",
      };
    }
    return {
      status: "ok",
      player: publicPlayer(resolved.ctx, resolved.player),
      openInjuries: rows.map(publicInjury),
    };
  }

  const teamRes = resolveTeamOrFail(catalog, input.team ?? "", input.league);
  if (!teamRes.ok) return teamRes.error;
  const rows = await dbx.listOpenInjuriesForTeam(teamRes.team.id);
  if (rows.length === 0) {
    const feedEmpty = !(await dbx.hasAnyInjuries());
    return {
      status: "ok",
      team: teamSummary(catalog, teamRes.team),
      openInjuries: [],
      note: feedEmpty
        ? `no injury rows in the canonical database at all — the injury feed is ${NOT_YET_INGESTED}, so absence here is NOT evidence the roster is healthy`
        : "no open injury reports for this team",
    };
  }
  // A team's report lists only players on its roster: a row left behind by
  // a trade or a release is dropped and reported, never shown.
  const roster = rosterOf(
    storedPlayers(await dbx.listPlayers()),
    teamRes.team.id,
    await liveRosterOf(teamRes.team, deps),
  );
  const checked = checkAgainstRoster(
    { id: teamRes.team.id, name: clean(teamRes.team.name) },
    rows.map((row) => ({
      player: row.playerName === null ? null : clean(row.playerName),
      position: row.position,
      status: row.status,
      playerTeamId: row.playerTeamId,
      row,
    })),
    roster,
    "open injury reports",
  );
  reportWarnings(checked.warnings, { tool: "get_player_injury_status" }, deps);
  const dropped = rows.length - checked.kept.length;
  return {
    status: "ok",
    team: teamSummary(catalog, teamRes.team),
    openInjuries: checked.kept.map((k) => publicInjury(k.row)),
    ...(roster === null
      ? {
          note: "injury report withheld: the team's roster could not be read, so no listed name could be checked against it",
        }
      : {}),
    ...(dropped > 0 ? { droppedByRosterCheck: dropped } : {}),
    rosterSource: roster?.source ?? null,
  };
}

// ─── S-016 get_recent_games ─────────────────────────────────────────────────

export async function getRecentGames(
  dbx: SportsToolsDb,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = parseInput(recentGamesInput, raw, "get_recent_games");
  const limit = input.limit ?? 5;
  const catalog = await loadCatalog(dbx);
  const resolved = resolveTeamOrFail(catalog, input.team, input.league);
  if (!resolved.ok) return resolved.error;
  const team = resolved.team;
  // Preseason games are not results to reason from; each row says whether it
  // was a regular-season or a postseason game.
  const finals = evidenceFinals(catalog, await dbx.listEventsForTeam(team, 200)).slice(0, limit);
  if (finals.length === 0) {
    if (!(await dbx.hasAnyEvents())) {
      return {
        status: "unavailable",
        reason: `${NOT_YET_INGESTED} — no events in the canonical database yet`,
        team: teamSummary(catalog, team),
      };
    }
    return {
      status: "ok",
      team: teamSummary(catalog, team),
      games: [],
      note: "no finished games recorded for this team yet",
    };
  }
  return {
    status: "ok",
    team: teamSummary(catalog, team),
    games: finals.map((e) => {
      const side = sideOf(e, team) ?? "home";
      const us = side === "home" ? e.homeScore : e.awayScore;
      const them = side === "home" ? e.awayScore : e.homeScore;
      const result =
        us === null || them === null ? "unknown" : us > them ? "W" : us < them ? "L" : "T";
      return {
        ...publicGame(catalog, e),
        teamSide: side,
        opponent: opponentOf(e, side).name,
        result,
      };
    }),
  };
}

// ─── S-017 get_head_to_head ─────────────────────────────────────────────────

export async function getHeadToHead(
  dbx: SportsToolsDb,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = parseInput(headToHeadInput, raw, "get_head_to_head");
  const limit = input.limit ?? 10;
  const catalog = await loadCatalog(dbx);
  const a = resolveTeamOrFail(catalog, input.teamA, input.league);
  if (!a.ok) return { ...a.error, forTeam: clean(input.teamA) };
  const b = resolveTeamOrFail(catalog, input.teamB, input.league);
  if (!b.ok) return { ...b.error, forTeam: clean(input.teamB) };
  if (a.team.id === b.team.id) {
    throw new Error("get_head_to_head: teamA and teamB resolved to the same team");
  }

  const between = (await dbx.listEventsForTeam(a.team, 200)).filter(isFinal).filter((e) => {
    const sa = sideOf(e, a.team);
    const sb = sideOf(e, b.team);
    return sa !== null && sb !== null && sa !== sb;
  });
  // A preseason game is not a meeting: it is counted here and shown nowhere.
  const counted = evidenceFinals(catalog, between);
  const preseasonGamesExcluded = between.length - counted.length;
  const meetings = counted.slice(0, limit);
  const history = storedHistory(
    a.team,
    b.team,
    counted.flatMap((e): LiveMeeting[] => {
      const sa = sideOf(e, a.team) ?? "home";
      const us = sa === "home" ? e.homeScore : e.awayScore;
      const them = sa === "home" ? e.awayScore : e.homeScore;
      if (us === null || them === null) return [];
      return [
        { startsAt: e.startsAt, teamAtHome: sa === "home", teamScore: us, opponentScore: them },
      ];
    }),
  );

  if (meetings.length === 0) {
    if (!(await dbx.hasAnyEvents())) {
      return {
        status: "unavailable",
        reason: `${NOT_YET_INGESTED} — no events in the canonical database yet`,
      };
    }
    return {
      status: "ok",
      teams: [teamSummary(catalog, a.team), teamSummary(catalog, b.team)],
      games: [],
      preseasonGamesExcluded,
      ...(history ? { history } : {}),
      note: history
        ? "no finished meeting this season in Mantua's own events; `history` is the record on file and answers the question"
        : preseasonGamesExcluded > 0
          ? "no finished regular-season or postseason meetings between these teams recorded; preseason games are not meetings and are not listed"
          : "no finished meetings between these teams recorded",
    };
  }

  let aWins = 0;
  let bWins = 0;
  let ties = 0;
  const games = meetings.map((e) => {
    const sa = sideOf(e, a.team) ?? "home";
    const usA = sa === "home" ? e.homeScore : e.awayScore;
    const themA = sa === "home" ? e.awayScore : e.homeScore;
    if (usA !== null && themA !== null) {
      if (usA > themA) aWins += 1;
      else if (usA < themA) bWins += 1;
      else ties += 1;
    }
    return { ...publicGame(catalog, e), [`${clean(a.team.name)}Side`]: sa };
  });
  return {
    status: "ok",
    teams: [teamSummary(catalog, a.team), teamSummary(catalog, b.team)],
    summary: { [clean(a.team.name)]: aWins, [clean(b.team.name)]: bWins, ties },
    games,
    preseasonGamesExcluded,
    ...(history ? { history } : {}),
  };
}

/**
 * The record on file between two NFL franchises (1999 on, plus this
 * season's finals from Mantua's events), shaped for the chat: the totals,
 * the last five meetings with dates, and what a question about a number of
 * years can and cannot be answered from.
 */
function storedHistory(
  a: { key: string | null; name: string },
  b: { key: string | null; name: string },
  live: readonly LiveMeeting[],
): Record<string, unknown> | null {
  const teamA = clean(a.name);
  const teamB = clean(b.name);
  const h = headToHeadHistory(
    { code: teamCodeOfKey(a.key), name: teamA },
    { code: teamCodeOfKey(b.key), name: teamB },
    live,
  );
  if (h === null) return null;
  return {
    fromSeason: h.fromSeason,
    record: { [teamA]: h.teamWins, [teamB]: h.opponentWins, ties: h.ties, meetings: h.meetings },
    lastMeetings: h.last.map((m) => ({
      date: m.day,
      home: m.teamAtHome ? teamA : teamB,
      [teamA]: m.teamScore,
      [teamB]: m.opponentScore,
      playoff: m.playoff,
    })),
    text: h.text,
    howToUse:
      `Answer head-to-head questions from this. \`record\` is every meeting since ${String(h.fromSeason)}, playoffs included. ` +
      "For a question about the last N years, count the dated `lastMeetings` that fall inside the window and say which seasons that covers; " +
      "if the oldest listed meeting is still inside the window, there may be more, so give the count as 'at least' and add the record since " +
      `${String(h.fromSeason)}. Never answer that there is no data when this block is present.`,
  };
}

// ─── S-018 get_standings ────────────────────────────────────────────────────

export async function getStandings(
  dbx: SportsToolsDb,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = parseInput(standingsInput, raw, "get_standings");
  const catalog = await loadCatalog(dbx);
  if (catalog.leagues.length === 0) {
    return {
      status: "unavailable",
      reason: `${NOT_YET_INGESTED} — no leagues in the canonical database yet`,
    };
  }
  const lf = filterLeague(catalog, input.league);
  if (!lf.ok) return lf.error;
  const leagueIds = lf.leagueIds;
  const wanted = leagueIds
    ? catalog.leagues.filter((l) => leagueIds.includes(l.id))
    : catalog.leagues;

  const perLeague = await Promise.all(
    wanted.map(async (league) => {
      // Task 041: prefer the ingested standings snapshot (team_records) —
      // official wins/losses/ranks/streaks with `updatedAt` staleness. The
      // derived-from-finished-events table below stays the fallback.
      const recordRows = await dbx.listTeamRecordsForLeague(league.id);
      const pick = pickLatestSeason(recordRows);
      if (pick !== null) {
        const snapshot = recordRows.filter(
          (r) => r.season === pick.season && r.seasonType === pick.seasonType,
        );
        const teamsById = new Map(catalog.teams.map((t) => [t.id, t]));
        const nameOf = (r: TeamRecordRow): string => {
          const t = teamsById.get(r.teamId);
          return t ? t.name : "";
        };
        const rows = [...snapshot]
          .sort(
            (x, y) =>
              (x.divisionRank ?? Number.MAX_SAFE_INTEGER) -
                (y.divisionRank ?? Number.MAX_SAFE_INTEGER) ||
              y.wins - x.wins ||
              nameOf(x).localeCompare(nameOf(y)),
          )
          .map((r) => {
            const t = teamsById.get(r.teamId);
            return {
              team: t ? clean(t.name) : null,
              key: t ? clean(t.key) : null,
              ...publicTeamRecord(r),
            };
          });
        let asOf = 0;
        for (const r of snapshot) asOf = Math.max(asOf, r.updatedAt.getTime());
        return {
          league: clean(league.slug),
          source: "team_records" as const,
          season: clean(pick.season),
          seasonType: clean(pick.seasonType),
          asOf: new Date(asOf).toISOString(),
          standings: rows,
        };
      }

      // Regular-season finals of the latest season on file: a standings
      // table never counts a preseason game or an earlier season.
      const regular = evidenceFinals(
        catalog,
        await dbx.listEventsForLeague(league.id, 1000),
      ).filter((e) => seasonKindOf(e, league.slug) === "regular");
      const latest = regular.reduce((max, e) => Math.max(max, seasonYearOf(e.startsAt)), 0);
      const finals = regular.filter((e) => seasonYearOf(e.startsAt) === latest);
      const table = new Map<
        string,
        {
          team: string;
          wins: number;
          losses: number;
          ties: number;
          pointsFor: number;
          pointsAgainst: number;
        }
      >();
      const bump = (key: string | null, name: string, us: number, them: number): void => {
        const k = key ?? normalize(name);
        const row = table.get(k) ?? {
          team: clean(name),
          wins: 0,
          losses: 0,
          ties: 0,
          pointsFor: 0,
          pointsAgainst: 0,
        };
        row.pointsFor += us;
        row.pointsAgainst += them;
        if (us > them) row.wins += 1;
        else if (us < them) row.losses += 1;
        else row.ties += 1;
        table.set(k, row);
      };
      for (const e of finals) {
        if (e.homeScore === null || e.awayScore === null) continue;
        bump(e.homeTeamKey, e.homeTeam, e.homeScore, e.awayScore);
        bump(e.awayTeamKey, e.awayTeam, e.awayScore, e.homeScore);
      }
      const rows = [...table.values()]
        .map((r) => {
          const games = r.wins + r.losses + r.ties;
          return {
            ...r,
            winPct: games === 0 ? 0 : Number(((r.wins + r.ties / 2) / games).toFixed(3)),
          };
        })
        .sort((x, y) => y.winPct - x.winPct || y.wins - x.wins || x.team.localeCompare(y.team));
      return {
        league: clean(league.slug),
        source: "derived" as const,
        ...(rows.length > 0 ? { season: String(latest), seasonType: "regular" } : {}),
        standings: rows,
      };
    }),
  );

  const nonEmpty = perLeague.filter((l) => l.standings.length > 0);
  if (nonEmpty.length === 0) {
    return {
      status: "unavailable",
      reason: `${NOT_YET_INGESTED} — no standings snapshot and no finished games to derive one from`,
    };
  }
  const anyDerived = perLeague.some((l) => l.source === "derived" && l.standings.length > 0);
  const anyOfficial = perLeague.some((l) => l.source === "team_records");
  return {
    status: "ok",
    leagues: perLeague,
    note: [
      ...(anyOfficial
        ? [
            'leagues marked source "team_records" serve the ingested official standings snapshot (asOf = its last refresh)',
          ]
        : []),
      ...(anyDerived
        ? [
            'leagues marked source "derived" are aggregated from finished games — no official snapshot ingested for them yet',
          ]
        : []),
    ].join("; "),
  };
}

// ─── S-019 get_play_by_play ─────────────────────────────────────────────────

const playByPlayInput = z
  .object({
    team: nameQuery.optional(),
    league: leagueQuery,
    providerEventId: providerEventIdSchema.optional(),
    limit: z.number().int().min(1).max(100).optional(),
    /** One quarter (5 and up are overtime). Plays then come oldest first. */
    period: z.number().int().min(1).max(9).optional(),
  })
  .strict();

/** No game has this many plays; one read covers the whole log. */
const WHOLE_GAME_PLAYS = 600;

/** Entries in a play log that are not football plays. */
const NON_PLAY =
  /^(official timeout|timeout|end period|end of half|end of game|two-minute warning|coin toss)$/i;

/** A play description runs past the 80-character cap on names: an
 *  interception or a penalty is told at the end of the sentence. */
const PLAY_TEXT_MAX = 300;
const cleanPlayText = (text: string): string => sanitizeProviderText(text, PLAY_TEXT_MAX);

const PUNT = /punt/i;

function detailOf(play: GamePlayRow): Record<string, unknown> {
  return typeof play.detail === "object" && play.detail !== null
    ? (play.detail as Record<string, unknown>)
    : {};
}

function publicPlay(p: GamePlayRow): Record<string, unknown> {
  const d = detailOf(p);
  return {
    sequence: p.sequence,
    period: p.period,
    clock: p.clock === null ? null : clean(p.clock),
    playType: p.playType === null ? null : clean(p.playType),
    description: p.description === null ? null : cleanPlayText(p.description),
    team: p.teamKey === null ? null : clean(p.teamKey),
    scoringPlay: p.scoringPlay,
    homeScore: p.homeScore,
    awayScore: p.awayScore,
    // Present only when the feed that logged the play carries them.
    ...(typeof d["down"] === "number" ? { down: d["down"] } : {}),
    ...(typeof d["distance"] === "number" ? { distance: d["distance"] } : {}),
    ...(typeof d["fieldPosition"] === "string" ? { fieldPosition: clean(d["fieldPosition"]) } : {}),
    ...(typeof d["yards"] === "number" ? { yards: d["yards"] } : {}),
    ...(d["penalty"] === true ? { penalty: true } : {}),
    ...(d["turnover"] === true ? { turnover: true } : {}),
  };
}

/**
 * Every score and every turnover of the game, oldest first, each with its
 * quarter, clock and the score the play records. The whole-game read shows
 * only the newest plays; this keeps the plays that decide a game, so an
 * account never has to guess when one happened (the 2026-12-08 postmortem
 * put a second-quarter fumble "in the second half"). A turnover is what the
 * feed flags as one: a fumble the offense recovers is not.
 * @param chronological every stored play of the game, oldest first
 */
export function keyPlays(chronological: readonly GamePlayRow[]): Record<string, unknown>[] {
  return chronological.flatMap((p) => {
    const turnover = detailOf(p)["turnover"] === true;
    if (!p.scoringPlay && !turnover) return [];
    return [{ kind: turnover ? "turnover" : "score", ...publicPlay(p) }];
  });
}

/**
 * How many scores and turnovers each quarter holds, counted from the same
 * plays as keyPlays, so an account never has to count them itself (the
 * 2026-12-09 postmortem said "two more picks" in a quarter that had one).
 * Quarters with neither are left out.
 * @param chronological every stored play of the game, oldest first
 */
export function keyPlayCounts(
  chronological: readonly GamePlayRow[],
): { period: number; scores: number; turnovers: number }[] {
  const byPeriod = new Map<number, { period: number; scores: number; turnovers: number }>();
  for (const p of chronological) {
    const turnover = detailOf(p)["turnover"] === true;
    if ((!p.scoringPlay && !turnover) || p.period === null) continue;
    const row = byPeriod.get(p.period) ?? { period: p.period, scores: 0, turnovers: 0 };
    if (turnover) row.turnovers += 1;
    else row.scores += 1;
    byPeriod.set(p.period, row);
  }
  return [...byPeriod.values()].sort((a, b) => a.period - b.period);
}

/**
 * The score by quarter, from the running score on the stored plays. A
 * quarter's points are its closing score less the previous quarter's; a
 * quarter with no scored play on record reports null, never zero.
 * @param chronological every stored play of the game, oldest first
 * @param live whether the game is still being played
 */
export function quarterSummaries(
  chronological: readonly GamePlayRow[],
  live: boolean,
): Record<string, unknown>[] {
  const periods = [
    ...new Set(chronological.flatMap((p) => (p.period === null ? [] : [p.period]))),
  ].sort((a, b) => a - b);
  const latest = periods.at(-1);
  const out: Record<string, unknown>[] = [];
  let before: { home: number; away: number } | null = { home: 0, away: 0 };
  for (const period of periods) {
    const plays = chronological.filter((p) => p.period === period);
    const scored = plays.findLast((p) => p.homeScore !== null && p.awayScore !== null);
    const end =
      scored && scored.homeScore !== null && scored.awayScore !== null
        ? { home: scored.homeScore, away: scored.awayScore }
        : null;
    out.push({
      period,
      plays: plays.filter((p) => !NON_PLAY.test(p.playType ?? "")).length,
      scoreAtEnd: end,
      pointsInPeriod:
        end && before ? { home: end.home - before.home, away: end.away - before.away } : null,
      inProgress: live && period === latest,
    });
    before = end;
  }
  return out;
}

/**
 * Possessions, from the drive id the feed puts on each play (ESPN's). Each
 * says who had the ball, where and when it started, and the play that ended
 * it. Empty when the stored log carries no drive ids (Sportradar's rows).
 * Yardage is on the plays; a drive total is not derived, because penalties
 * and returns make the sum disagree with the official figure.
 * @param chronological the plays to group, oldest first
 */
export function driveSummaries(chronological: readonly GamePlayRow[]): Record<string, unknown>[] {
  const byDrive = new Map<string, GamePlayRow[]>();
  for (const p of chronological) {
    const id = detailOf(p)["driveId"];
    if (typeof id !== "string") continue;
    const list = byDrive.get(id);
    if (list) list.push(p);
    else byDrive.set(id, [p]);
  }
  const out: Record<string, unknown>[] = [];
  for (const plays of byDrive.values()) {
    const real = plays.filter((p) => !NON_PLAY.test(p.playType ?? ""));
    const first = real.at(0);
    const last = real.at(-1);
    if (!first || !last) continue;
    // The offense is whoever snaps on a down; a drive's opening kickoff
    // belongs to the kicking team.
    const scrimmage = real.find((p) => typeof detailOf(p)["down"] === "number");
    const opener = scrimmage ?? first;
    const position = detailOf(opener)["fieldPosition"];
    out.push({
      team: opener.teamKey === null ? null : clean(opener.teamKey),
      startPeriod: first.period,
      startClock: first.clock === null ? null : clean(first.clock),
      startFieldPosition: typeof position === "string" ? clean(position) : null,
      // Snaps from scrimmage, the way a drive chart counts them: no punts,
      // no plays wiped out by a penalty.
      plays: real.filter((p) => {
        const d = detailOf(p);
        return (
          typeof d["down"] === "number" && d["penalty"] !== true && !PUNT.test(p.playType ?? "")
        );
      }).length,
      lastPlay: {
        period: last.period,
        clock: last.clock === null ? null : clean(last.clock),
        playType: last.playType === null ? null : clean(last.playType),
        description: last.description === null ? null : cleanPlayText(last.description),
      },
      scored: real.some((p) => p.scoringPlay),
    });
  }
  return out;
}

export async function getPlayByPlay(
  dbx: SportsToolsDb,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = parseInput(playByPlayInput, raw, "get_play_by_play");
  if (input.team === undefined && input.providerEventId === undefined) {
    throw new Error("get_play_by_play: provide `team` or `providerEventId`");
  }
  const catalog = await loadCatalog(dbx);

  // Resolve the game: exact id wins; a team query prefers the live game,
  // then the most recent game that has actually started (a scheduled game
  // cannot have plays), then whatever is newest.
  let event: EventRow | null;
  if (input.providerEventId !== undefined) {
    event = await dbx.getEventByProviderEventId(input.providerEventId);
    if (!event) {
      if (!(await dbx.hasAnyEvents())) {
        return {
          status: "unavailable",
          reason: `${NOT_YET_INGESTED} — no events in the canonical database yet`,
        };
      }
      return {
        status: "not_found",
        note: `No event with providerEventId ${clean(input.providerEventId)}.`,
      };
    }
  } else {
    const resolved = resolveTeamOrFail(catalog, input.team ?? "", input.league);
    if (!resolved.ok) return resolved.error;
    const teamEvents = await dbx.listEventsForTeam(resolved.team, 50);
    event =
      teamEvents.find((e) => e.status === "in_progress") ??
      teamEvents.find((e) => e.status === "final") ??
      teamEvents.at(0) ??
      null;
    if (!event) {
      return {
        status: "not_found",
        note: `No games recorded for ${clean(resolved.team.name)}.`,
        team: teamSummary(catalog, resolved.team),
      };
    }
  }

  // Task 041: the plays come from the ingested `game_plays` log. Empty is a
  // structured unavailable — the pbp pass only covers live and just-finished
  // games, so a scheduled or long-past game honestly has no stored plays.
  const all = await dbx.listPlaysForEvent(event.id, WHOLE_GAME_PLAYS);
  if (all.length === 0) {
    return {
      status: "unavailable",
      reason: `${NOT_YET_INGESTED} — no plays stored for this game (play-by-play ingestion covers live and just-finished games)`,
      plays: null,
      game: publicGame(catalog, event),
    };
  }
  const chronological = [...all].reverse();
  const quarters = quarterSummaries(chronological, event.status === "in_progress");

  // One quarter reads start to finish; the whole game reads latest first.
  if (input.period !== undefined) {
    const inPeriod = chronological.filter((p) => p.period === input.period);
    if (inPeriod.length === 0) {
      return {
        status: "unavailable",
        reason: `No plays stored for period ${String(input.period)} of this game — it has not been played yet, or its plays are not ingested.`,
        plays: null,
        game: publicGame(catalog, event),
        quarters,
      };
    }
    const shown = inPeriod.slice(0, input.limit ?? 100);
    return {
      status: "ok",
      game: publicGame(catalog, event),
      scoreAsOf: event.lastPolledAt ? event.lastPolledAt.toISOString() : null,
      period: input.period,
      order: "oldest first",
      count: shown.length,
      playsInPeriod: inPeriod.length,
      quarters,
      teamTotals: publicTeamTotals(event),
      drives: driveSummaries(inPeriod),
      plays: shown.map(publicPlay),
    };
  }

  const shown = all.slice(0, input.limit ?? 40);
  return {
    status: "ok",
    game: publicGame(catalog, event),
    scoreAsOf: event.lastPolledAt ? event.lastPolledAt.toISOString() : null,
    order: "newest first",
    count: shown.length,
    playsStored: all.length,
    quarters,
    teamTotals: publicTeamTotals(event),
    keyPlays: keyPlays(chronological),
    keyPlayCounts: keyPlayCounts(chronological),
    drives: driveSummaries(chronological),
    plays: shown.map(publicPlay),
  };
}

// ─── S-020 market tools ─────────────────────────────────────────────────────

const USDC_DECIMALS = 1e6;

export async function getMarketPrice(
  dbx: SportsToolsDb,
  raw: unknown,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const input = parseInput(marketIdInput, raw, "get_market_price");
  const market = await dbx.getMarket(input.marketId);
  if (!market) {
    return {
      status: "not_found",
      note: "No market with this id in the canonical database — take marketIds from get_game.",
    };
  }
  const latest = (await dbx.listMarketPrices(input.marketId, 1)).at(0);
  if (!latest) {
    return {
      status: "unavailable",
      reason: `${NOT_YET_INGESTED} — no price captures for this market yet (pool not seeded or the price sweep hasn't run)`,
      market: {
        marketId: market.marketId,
        state: market.state,
        outcomeIndex: market.outcomeIndex,
        openingProbability:
          market.openingProbability === null ? null : Number(market.openingProbability),
      },
    };
  }
  const p = Number(latest.impliedProbability);
  return {
    status: "ok",
    marketId: market.marketId,
    state: market.state,
    outcomeIndex: market.outcomeIndex,
    impliedProbability: p,
    impliedProbabilityBps: Math.round(p * 10_000),
    source: latest.source,
    capturedAt: latest.capturedAt.toISOString(),
    ageSeconds: Math.max(0, Math.round((now.getTime() - latest.capturedAt.getTime()) / 1000)),
  };
}

export async function getMarketHistory(
  dbx: SportsToolsDb,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = parseInput(marketHistoryInput, raw, "get_market_history");
  const market = await dbx.getMarket(input.marketId);
  if (!market) {
    return {
      status: "not_found",
      note: "No market with this id in the canonical database — take marketIds from get_game.",
    };
  }
  const limit = input.limit ?? 50;
  const rows = await dbx.listMarketPrices(input.marketId, limit);
  if (rows.length === 0) {
    return {
      status: "unavailable",
      reason: `${NOT_YET_INGESTED} — no price history captured for this market yet`,
      marketId: market.marketId,
    };
  }
  const series = [...rows]
    .sort((a, b) => a.capturedAt.getTime() - b.capturedAt.getTime())
    .map((r) => ({
      capturedAt: r.capturedAt.toISOString(),
      impliedProbability: Number(r.impliedProbability),
      source: r.source,
    }));
  const first = series.at(0);
  const last = series.at(-1);
  return {
    status: "ok",
    marketId: market.marketId,
    points: series,
    count: series.length,
    ...(first !== undefined && last !== undefined
      ? {
          changeOverWindow: Number((last.impliedProbability - first.impliedProbability).toFixed(5)),
        }
      : {}),
  };
}

export async function getMarketVolume(
  dbx: SportsToolsDb,
  raw: unknown,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const input = parseInput(marketVolumeInput, raw, "get_market_volume");
  const market = await dbx.getMarket(input.marketId);
  if (!market) {
    return {
      status: "not_found",
      note: "No market with this id in the canonical database — take marketIds from get_game.",
    };
  }
  const windowHours = input.windowHours ?? 24;
  const since = new Date(now.getTime() - windowHours * 3_600_000);
  const fills = await dbx.listMarketFillsSince(input.marketId, since);
  let buys = 0;
  let sells = 0;
  let buyUsdc = 0;
  let sellUsdc = 0;
  let tokens = 0;
  for (const f of fills) {
    const usdc = Number(f.usdcRaw) / USDC_DECIMALS;
    tokens += Number(f.tokensRaw) / USDC_DECIMALS;
    if (f.direction === "buy") {
      buys += 1;
      buyUsdc += usdc;
    } else {
      sells += 1;
      sellUsdc += usdc;
    }
  }
  return {
    status: "ok",
    marketId: market.marketId,
    windowHours,
    trades: fills.length,
    buys,
    sells,
    buyVolumeUsdc: Number(buyUsdc.toFixed(6)),
    sellVolumeUsdc: Number(sellUsdc.toFixed(6)),
    totalVolumeUsdc: Number((buyUsdc + sellUsdc).toFixed(6)),
    tokensTraded: Number(tokens.toFixed(6)),
    ...(fills.length === 0
      ? {
          note: "zero fills recorded in the window — the fill index only sees confirmed app trades, so this is either genuinely no trading or indexing still pending; do not infer illiquidity from it alone",
        }
      : {}),
  };
}

// ─── task 056 / A-021 mantua_get_market ─────────────────────────────────────

const marketOverviewInput = z
  .object({
    providerEventId: z.string().trim().min(1).max(64).optional(),
    marketId: marketIdSchema.optional(),
  })
  .strict()
  .refine((v) => v.providerEventId !== undefined || v.marketId !== undefined, {
    message: "providerEventId or marketId is required",
  });

/**
 * One call for everything the agent needs to reason about a game's markets
 * (A-021): the game, and per market — the public row, the latest captured
 * price with its age, pool depth, and 24 h fill volume. Composes the same
 * readers the single-purpose tools use; a missing capture is reported
 * per field, never invented.
 */
export async function getMarketOverview(
  dbx: SportsToolsDb,
  raw: unknown,
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const input = parseInput(marketOverviewInput, raw, "mantua_get_market");
  const catalog = await loadCatalog(dbx);
  let event: EventRow | null = null;
  if (input.providerEventId !== undefined) {
    event = await dbx.getEventByProviderEventId(input.providerEventId);
  } else if (input.marketId !== undefined) {
    const m = await dbx.getMarket(input.marketId);
    if (!m) {
      return {
        status: "not_found",
        note: "No market with this id in the canonical database — take ids from mantua_search_markets or get_game.",
      };
    }
    // The market's event: walk the league events (the seam has no event-by-id).
    for (const league of catalog.leagues) {
      const hit = (await dbx.listEventsForLeague(league.id, 500)).find((e) => e.id === m.eventId);
      if (hit) {
        event = hit;
        break;
      }
    }
  }
  if (!event) {
    if (!(await dbx.hasAnyEvents())) {
      return {
        status: "unavailable",
        reason: `${NOT_YET_INGESTED} — no events in the canonical database yet`,
      };
    }
    return {
      status: "not_found",
      note: "No game with this id in the canonical database — take providerEventId from mantua_search_markets.",
    };
  }
  const eventMarkets = await dbx.listMarketsForEvent(event.id);
  const since = new Date(now.getTime() - 24 * 3_600_000);
  const marketsOut = await Promise.all(
    eventMarkets.map(async (m) => {
      const [captures, fills] = await Promise.all([
        dbx.listMarketPrices(m.marketId, 25),
        dbx.listMarketFillsSince(m.marketId, since),
      ]);
      const latest = captures.at(0);
      const withDepth = captures.find((c) => c.liquidityRaw !== null);
      let volume = 0;
      for (const f of fills) volume += Number(f.usdcRaw) / USDC_DECIMALS;
      const p = latest ? Number(latest.impliedProbability) : null;
      return {
        ...publicMarket(event, m),
        price:
          latest && p !== null
            ? {
                impliedProbabilityBps: Math.round(p * 10_000),
                source: latest.source,
                capturedAt: latest.capturedAt.toISOString(),
                ageSeconds: Math.max(
                  0,
                  Math.round((now.getTime() - latest.capturedAt.getTime()) / 1000),
                ),
              }
            : null,
        liquidityUsdc:
          m.poolId === null || !withDepth || withDepth.liquidityRaw === null
            ? null
            : Number((Number(withDepth.liquidityRaw) / USDC_DECIMALS).toFixed(6)),
        volume24hUsdc: Number(volume.toFixed(6)),
        trades24h: fills.length,
      };
    }),
  );
  return {
    status: "ok",
    game: publicGame(catalog, event),
    markets: marketsOut,
    ...(eventMarkets.length === 0
      ? { marketsNote: "no markets recorded for this game yet (created at market-generation time)" }
      : {}),
    notes: [
      "price null = no capture yet; liquidityUsdc null = pool not deployed or no depth capture; volume counts confirmed app fills only.",
    ],
  };
}

// ─── task 059 / A-004, A-022 mantua_analyze_market (sports_intelligence) ────

const analyzeMarketInput = z
  .object({
    team: z.string().trim().min(1).max(60).optional(),
    providerEventId: z.string().trim().min(1).max(64).optional(),
    marketId: marketIdSchema.optional(),
    /** Which side to analyze when identified by event: 0 home, 1 away. */
    outcomeIndex: z.union([z.literal(0), z.literal(1)]).optional(),
    league: z.string().trim().min(1).max(16).optional(),
  })
  .strict()
  .refine(
    (v) => v.team !== undefined || v.providerEventId !== undefined || v.marketId !== undefined,
    { message: "team, providerEventId or marketId is required" },
  );

function recordOf(rows: readonly TeamRecordRow[]): SideFacts["record"] {
  const pick = pickLatestSeason(rows);
  if (!pick) return null;
  const row = rows.find((r) => r.season === pick.season && r.seasonType === pick.seasonType);
  return row ? { wins: row.wins, losses: row.losses, ties: row.ties } : null;
}

/** One read of a team's rows: the estimator's inputs and the game snapshot
 *  are both cut from it, so neither can see a different table. */
interface TeamRows {
  records: TeamRecordRow[];
  injuries: OpenInjuryRow[];
  events: EventRow[];
}

async function readTeamRows(dbx: SportsToolsDb, team: TeamRow): Promise<TeamRows> {
  const [records, injuries, events] = await Promise.all([
    dbx.listTeamRecordsForTeam(team.id),
    dbx.listOpenInjuriesForTeam(team.id),
    dbx.listEventsForTeam(team, 200),
  ]);
  return { records, injuries, events };
}

/**
 * The estimator's inputs for one side, exactly as the registered model
 * takes them (roster-rules.ts). They are the model's and are not what a
 * reader is shown: every stated fact comes from the game snapshot.
 */
function sideFacts(
  team: TeamRow,
  { records, injuries, events }: TeamRows,
  allPlayers: readonly PlayerRow[],
  limit = 5,
): SideFacts {
  // Task 084 — preseason finals never feed record, form, margin or h2h.
  const allFinals = regularSeasonFinals(events);
  const finals = allFinals.slice(0, limit);
  const starterQb = starterQuarterbackId(allPlayers.filter((p) => p.teamId === team.id));
  const recentForm = finals.map((e): "W" | "L" | "T" => {
    const side = sideOf(e, team) ?? "home";
    const us = (side === "home" ? e.homeScore : e.awayScore) ?? 0;
    const them = (side === "home" ? e.awayScore : e.homeScore) ?? 0;
    return us > them ? "W" : us < them ? "L" : "T";
  });
  // Task 079 slice 3 — season points for and against, from every final on file.
  const margin = allFinals.reduce(
    (m, e) => {
      const side = sideOf(e, team) ?? "home";
      m.pointsFor += (side === "home" ? e.homeScore : e.awayScore) ?? 0;
      m.pointsAgainst += (side === "home" ? e.awayScore : e.homeScore) ?? 0;
      m.games += 1;
      return m;
    },
    { pointsFor: 0, pointsAgainst: 0, games: 0 },
  );
  return {
    name: clean(team.name),
    record: recordOf(records),
    recentForm,
    margin: margin.games > 0 ? margin : null,
    injuries: injuries.map((i) => ({
      status: clean(i.status),
      player: i.playerName === null ? null : clean(i.playerName),
      position: i.position === null ? null : clean(i.position),
      // Goal 3 — when it was reported and how many finals the team has
      // played since: the estimator treats a long-standing absence as
      // already in the record rather than penalising it again.
      reportedAt: i.reportedAt.toISOString(),
      gamesSince: allFinals.filter((e) => e.startsAt.getTime() > i.reportedAt.getTime()).length,
      // Task 084 — a quarterback gets the quarterback weight only when he is
      // the starter; null when the roster carries no stats to decide.
      isStarter:
        (i.position ?? "").toUpperCase() !== "QB"
          ? null
          : starterQb === null
            ? null
            : i.playerId === starterQb,
    })),
  };
}

function teamOnSide(catalog: Catalog, e: EventRow, side: "home" | "away"): TeamRow | undefined {
  const id = side === "home" ? e.homeTeamId : e.awayTeamId;
  const key = side === "home" ? e.homeTeamKey : e.awayTeamKey;
  return catalog.teams.find((t) => t.id === id || (key !== null && t.key === key));
}

/**
 * The `sports_intelligence` skill as one tool: identify the game and side,
 * gather records, form, injuries, head-to-head, live score and the market's
 * price/depth from the canonical database, and run the transparent
 * estimator. Returns the analysis with every weight shown, the market
 * discrepancy, risks, a suggested action and the exact
 * `mantua_simulate_trade` arguments for it. Never trades.
 */
/** Task 112 — optional external readers; absent in tests and in the gaps scan. */
export interface AnalyzeDeps {
  /** The prediction markets' listings (cached in production). */
  venues?: (league: string) => Promise<VenueSet>;
  /** Evaluation only (the scheduled legacy checkpoint): score the deployed
   *  estimator itself, whatever the slot serves. Never set on a path whose
   *  output a user or the chat model reads. */
  evaluateEstimator?: boolean;
  /** The forecast for the game's hours (owner, 2026-11-29). Context for the
   *  brief and the analyst, never an input to the probability. */
  weather?: (game: WeatherGame, now: Date) => Promise<GameWeather | null>;
  /** A team's quarterbacks in depth-chart order, by canonical team code
   *  (owner, 2026-11-29). Context for the brief, never an estimator input. */
  depthChart?: (teamCode: string) => Promise<string[] | null>;
  /** A team's current roster by canonical team code (owner, 2026-12-07):
   *  every named player is checked against it. Absent: the stored roster. */
  roster?: (teamCode: string) => Promise<string[] | null>;
  /** Told of every dropped player and unreadable roster. Default: the log. */
  onValidationWarning?: (w: SnapshotWarning) => void;
  /** Task 115 — a season's stored rows (lib/season), for the brief's
   *  "Season context". Context only, never an estimator input. */
  season?: (season: number) => Promise<SeasonRows>;
}

export async function analyzeMarket(
  dbx: SportsToolsDb,
  raw: unknown,
  now: Date = new Date(),
  /** The forecast ledger: every successful analysis is a forecast. */
  sink?: ForecastSink,
  deps: AnalyzeDeps = {},
): Promise<Record<string, unknown>> {
  const out = await analyzeMarketInner(dbx, raw, now, deps);
  // The ledger records the probabilities Mantua's model forms. When the slot
  // serves the market consensus there is none: a row would score the market
  // against itself under the model's name.
  // A store-served model's forecasts are recorded and scored in the live
  // store by the batch job; a ledger row would file them under the
  // estimator's version.
  const served = (out as { production?: { source?: string; model?: string | null } }).production;
  const ledgerModel =
    served?.source !== "market consensus" && !(served?.model && STORE_SERVED.has(served.model));
  if (ledgerModel) sink?.observe(out, raw);
  return out;
}

async function analyzeMarketInner(
  dbx: SportsToolsDb,
  raw: unknown,
  now: Date,
  deps: AnalyzeDeps = {},
): Promise<Record<string, unknown>> {
  const input = parseInput(analyzeMarketInput, raw, "mantua_analyze_market");
  const catalog = await loadCatalog(dbx);

  // 1. The game and the side.
  let event: EventRow | null = null;
  let side: "home" | "away" | null = null;
  if (input.team !== undefined) {
    const game = await getGame(
      dbx,
      { team: input.team, ...(input.league ? { league: input.league } : {}) },
      now,
    );
    if (game["status"] !== "ok") return game;
    const pe = (game["game"] as { providerEventId: string }).providerEventId;
    event = await dbx.getEventByProviderEventId(pe);
    side = game["teamSide"] === "away" ? "away" : "home";
  } else if (input.providerEventId !== undefined) {
    event = await dbx.getEventByProviderEventId(input.providerEventId);
    side = input.outcomeIndex === 1 ? "away" : "home";
  } else if (input.marketId !== undefined) {
    const m = await dbx.getMarket(input.marketId);
    if (!m)
      return { status: "not_found", note: "No market with this id in the canonical database." };
    for (const league of catalog.leagues) {
      const hit = (await dbx.listEventsForLeague(league.id, 500)).find((e) => e.id === m.eventId);
      if (hit) {
        event = hit;
        break;
      }
    }
    side = m.outcomeIndex === 1 ? "away" : "home";
  }
  if (!event || side === null) {
    return {
      status: "not_found",
      note: "No game found for that identifier — take providerEventId from mantua_search_markets.",
    };
  }
  const teamRow = teamOnSide(catalog, event, side);
  const oppRow = teamOnSide(catalog, event, side === "home" ? "away" : "home");
  if (!teamRow || !oppRow) {
    return {
      status: "unavailable",
      reason: `${NOT_YET_INGESTED} — one of the teams is not in the canonical catalog yet`,
      game: publicGame(catalog, event),
    };
  }

  // 2. Facts for both sides, head-to-head, market.
  const allPlayers = await dbx.listPlayers();
  const [teamRows, oppRows, overview] = await Promise.all([
    readTeamRows(dbx, teamRow),
    readTeamRows(dbx, oppRow),
    getMarketOverview(dbx, { providerEventId: event.providerEventId }, now),
  ]);
  // The estimator's inputs, as the registered model takes them. They feed
  // analyzeSide and the forecast ledger only.
  const team = sideFacts(teamRow, teamRows, allPlayers);
  const opponent = sideFacts(oppRow, oppRows, allPlayers);
  const allMeetings = regularSeasonFinals(teamRows.events).filter(
    (e) => sideOf(e, oppRow) !== null,
  );
  const meetings = allMeetings.slice(0, 6);
  let h2h: AnalysisFacts["headToHead"] = null;
  if (meetings.length > 0) {
    let tw = 0;
    let ow = 0;
    let ties = 0;
    for (const e of meetings) {
      const s = sideOf(e, teamRow) ?? "home";
      const us = (s === "home" ? e.homeScore : e.awayScore) ?? 0;
      const them = (s === "home" ? e.awayScore : e.homeScore) ?? 0;
      if (us > them) tw += 1;
      else if (us < them) ow += 1;
      else ties += 1;
    }
    h2h = { teamWins: tw, opponentWins: ow, ties };
  }
  const outcomeIndex: 0 | 1 = side === "home" ? 0 : 1;
  const marketsOut =
    overview["status"] === "ok" ? (overview["markets"] as Record<string, unknown>[]) : [];
  const market = marketsOut.find((m) => m["outcomeIndex"] === outcomeIndex) ?? null;
  const price = market
    ? (market["price"] as { impliedProbabilityBps: number; ageSeconds: number } | null)
    : null;
  const liquidity = market ? (market["liquidityUsdc"] as number | null) : null;
  const live =
    event.status === "in_progress" && event.homeScore !== null && event.awayScore !== null
      ? side === "home"
        ? { teamScore: event.homeScore, opponentScore: event.awayScore }
        : { teamScore: event.awayScore, opponentScore: event.homeScore }
      : null;

  const estimated = analyzeSide({
    league: leagueSlugOf(catalog, event.leagueId),
    side,
    team,
    opponent,
    headToHead: h2h,
    live,
    gameStatus: event.status,
    marketImpliedBps: price ? price.impliedProbabilityBps : null,
    marketAgeSeconds: price ? price.ageSeconds : null,
    liquidityUsdc: liquidity,
    delayed: false,
  });

  const fadeIndex: 0 | 1 = outcomeIndex === 0 ? 1 : 0;
  // The sportsbook line for this side, when the feed carried one: the
  // reference to compare against while no pool price exists.
  const homeBook = event.homeWinProbabilityBps ?? null;
  const bookBps = homeBook === null ? null : side === "home" ? homeBook : 10_000 - homeBook;
  // Task 010 — the slot decides what is served: the deployed estimator while
  // it is the production model, otherwise the market consensus (kill switch,
  // demotion, no approved model). No shadow model's output reaches this path.
  const nflServed =
    leagueSlugOf(catalog, event.leagueId) === "nfl" && deps.evaluateEstimator !== true;
  // Beta iteration 5 — with the owner's switch on, the analysis shows the
  // Mantua score model whatever the slot serves (score-model.ts). The slot
  // itself is untouched: this is what is displayed, not a promotion.
  const scoreRef = nflServed && dbx.scoreModel ? await dbx.scoreModel().catch(() => null) : null;
  const slot = scoreServing(
    nflServed && dbx.productionSlot ? await dbx.productionSlot() : INITIAL_SERVING,
    scoreRef,
  );
  // A production model computed by the batch job is served from its stored
  // current forecast for this game; read only when the log names it.
  const stored =
    typeof slot === "object" && STORE_SERVED.has(slot.model)
      ? currentForecast(
          dbx.servingForecast
            ? await dbx.servingForecast(slot, event.providerEventId).catch(() => null)
            : null,
          { status: event.status, kickoffMs: event.startsAt.getTime() },
          now.getTime(),
        )
      : null;
  const production = serve(
    slot,
    estimated.probabilityBps,
    bookBps ?? (price ? price.impliedProbabilityBps : null),
    stored,
    side,
  );
  if (production.bps === null)
    return {
      status: "unavailable",
      reason: `${production.statement} No market price is available for this game.`,
    };
  const analysis = servedAnalysis(estimated, production);
  // Reliability brief (2026-10-30): the clock (Goal 1) and the edge gate
  // (Goal 4) ride with every analysis so the narrative has no room to
  // invent a calendar or call a gap "value".
  const timing = kickoffContext(event.startsAt, now, event.status);
  // The ledger's track record is the estimator's. A store-served model is
  // scored in the live store instead, so here it has none: the edge gate
  // then reports its gap as uncalibrated, never as value.
  const storeServed =
    production.source === "model" &&
    production.model !== null &&
    STORE_SERVED.has(production.model);
  const calibration = !storeServed && dbx.calibrationStatus ? await dbx.calibrationStatus() : null;
  const edge =
    production.source === "market consensus"
      ? NO_ESTIMATE_EDGE(production)
      : qualifyEdge({
          probabilityBps: analysis.probabilityBps,
          poolBps: price ? price.impliedProbabilityBps : null,
          poolAgeSeconds: price ? price.ageSeconds : null,
          liquidityUsdc: liquidity,
          bookBps,
          calibration,
          thresholdBps: EDGE_THRESHOLD_BPS,
        });
  // Task 110 — the structured matchup brief (spec §3), derived from the
  // same inputs: nothing new is modelled, unverified figures say so.
  const marketIdForBrief = market ? (market["marketId"] as string) : null;
  const moveTodayPoints = marketIdForBrief
    ? priceMoveOverWindow(
        (await dbx.listMarketPrices(marketIdForBrief, 50)).map((p) => ({
          impliedProbability: p.impliedProbability,
          capturedAt: p.capturedAt,
        })),
        now,
      )
    : null;
  const leagueSlug = leagueSlugOf(catalog, event.leagueId) ?? "nfl";
  // Started before the venue read so the two run side by side; a failed
  // read is "not available", never a failed analysis.
  const weatherRead: Promise<GameWeather | null> = deps.weather
    ? deps
        .weather(
          {
            league: leagueSlug,
            homeTeamKey: event.homeTeamKey,
            startsAt: event.startsAt,
            status: event.status,
            venueName: event.venueName ?? null,
            venueIndoor: event.venueIndoor ?? null,
            neutralSite: event.neutralSite ?? null,
          },
          now,
        )
        .catch(() => null)
    : Promise.resolve(null);
  // Known facts (owner, 2026-11-29): the quarterbacks, the franchises'
  // history and the recorded line. Read beside the weather; a failed read
  // is "not read", never a failed analysis. None of it reaches the estimator.
  const isNfl = leagueSlug === "nfl";
  // Task 115 — what this season's stored games say about both teams. A
  // failed read is "not read" (null text), never a failed analysis.
  const seasonRead: Promise<string | null> | null =
    isNfl && deps.season
      ? deps
          .season(seasonYearOf(event.startsAt))
          .then((rows) =>
            matchupSeasonText(
              seasonYearOf(event.startsAt),
              rows,
              now.getTime(),
              event.startsAt.getTime(),
              { name: clean(teamRow.name), key: teamRow.key },
              { name: clean(oppRow.name), key: oppRow.key },
            ),
          )
          .catch(() => null)
      : null;
  const depthOf = (t: TeamRow): Promise<string[] | null> => {
    const code = teamCodeOfKey(t.key);
    return isNfl && deps.depthChart && code !== null
      ? deps.depthChart(code).catch(() => null)
      : Promise.resolve(null);
  };
  const depthReads = Promise.all([depthOf(teamRow), depthOf(oppRow)]);
  const rosterReads = Promise.all([liveRosterOf(teamRow, deps), liveRosterOf(oppRow, deps)]);
  const lineRead: Promise<LineObservation[]> = dbx.listLineObservations
    ? dbx.listLineObservations(event.providerEventId).catch(() => [])
    : Promise.resolve([]);
  let venueMatches: VenueMatches | null = null;
  if (deps.venues) {
    try {
      venueMatches = matchVenues(event, await deps.venues(leagueSlug));
    } catch (err) {
      venueMatches = {
        polymarket: null,
        kalshi: null,
        notes: { polymarket: String(err), kalshi: String(err) },
      };
    }
  }
  const weather = await weatherRead;
  const [teamDepth, oppDepth] = await depthReads;
  const [teamLive, oppLive] = await rosterReads;
  // The one snapshot of this game (owner's report, 2026-12-07). The brief
  // below, the slate and the dossier state their facts from it and from
  // nothing else: record and point differential off the standings row,
  // head-to-head and form without preseason games, the line's direction
  // computed, every named player checked against the roster.
  const storedRoster = storedPlayers(allPlayers);
  const snapshotTeam = (
    t: TeamRow,
    other: TeamRow,
    rows: TeamRows,
    facts: SideFacts,
    live: string[] | null,
    depth: string[] | null,
  ): SnapshotTeamInput => ({
    id: t.id,
    name: clean(t.name),
    code: isNfl ? teamCodeOfKey(t.key) : null,
    standings: rows.records,
    games: teamGamesOf(rows.events, t, other),
    injuries: rows.injuries.map((r, n) => ({
      player: r.playerName === null ? null : clean(r.playerName),
      position: r.position === null ? null : clean(r.position),
      status: clean(r.status),
      reportedAt: r.reportedAt.toISOString(),
      isStarter: facts.injuries.at(n)?.isStarter ?? null,
      ...(r.playerTeamId !== undefined ? { playerTeamId: r.playerTeamId } : {}),
    })),
    players: storedRoster,
    liveRoster: live?.map(clean) ?? null,
    depthQuarterbacks: depth?.map(clean) ?? null,
  });
  const sideInputs = {
    team: snapshotTeam(teamRow, oppRow, teamRows, team, teamLive, teamDepth),
    opponent: snapshotTeam(oppRow, teamRow, oppRows, opponent, oppLive, oppDepth),
  };
  const bundle: SnapshotBundle = buildGameSnapshot({
    providerEventId: event.providerEventId,
    league: leagueSlug,
    startsAt: event.startsAt,
    seasonType: event.seasonType ?? null,
    home: side === "home" ? sideInputs.team : sideInputs.opponent,
    away: side === "home" ? sideInputs.opponent : sideInputs.team,
    lineObservations: await lineRead,
    nowMs: now.getTime(),
  });
  const snapshot = bundle.snapshot;
  reportWarnings(bundle.warnings, { providerEventId: event.providerEventId }, deps);
  const view = bundle.view(side);
  const brief = matchupBrief({
    quarterbackReads: view.quarterbackReads,
    history: view.history,
    ...(seasonRead ? { season: { text: await seasonRead } } : {}),
    lineHistory: view.line,
    facts: factsOf(snapshot),
    weather: weather ? { text: weather.text, status: weather.status } : null,
    providerEventId: event.providerEventId,
    team: team.name,
    opponent: opponent.name,
    side,
    gameStatus: event.status,
    startsAt: event.startsAt,
    nowMs: now.getTime(),
    kickoffEastern: timing.kickoffEastern,
    probabilityBps: analysis.probabilityBps,
    confidence: analysis.confidence,
    bookBps,
    poolBps: price ? price.impliedProbabilityBps : null,
    poolAgeSeconds: price ? price.ageSeconds : null,
    poolOpen: market !== null && market["state"] === "OPEN",
    liquidityUsdc: liquidity,
    moveTodayPoints,
    evidence: analysis.evidence,
    riskFactors: analysis.riskFactors,
    teamFacts: view.team,
    opponentFacts: view.opponent,
    calibration,
    venues: venueMatches,
    marketId: marketIdForBrief,
    league: leagueSlug,
    consensus: production.source === "market consensus",
    storeServed,
  });
  // Beta iteration 5 — the single score: Mantua's probability, the market
  // price for the same team (the pool price when a Mantua market has one,
  // else the sportsbook line) and the difference, shown as the edge.
  const scoreReference = price ? price.impliedProbabilityBps : bookBps;
  const score =
    scoreRef === null
      ? null
      : storeServed
        ? {
            status: "ok" as const,
            model: production.model,
            version: production.version,
            team: team.name,
            ...mantuaScore(analysis.probabilityBps, scoreReference),
            marketSource:
              scoreReference === null
                ? null
                : price
                  ? "Mantua market price"
                  : "sportsbook line, vig removed",
            note: EDGE_NOTE,
          }
        : { status: "unavailable" as const, reason: production.statement };
  return {
    status: "ok",
    skill: "sports_intelligence",
    production: {
      source: production.source,
      model: production.model,
      version: production.version,
      statement: production.statement,
    },
    game: publicGame(catalog, event),
    side,
    team: team.name,
    opponent: opponent.name,
    timing,
    edge,
    ...(score ? { score } : {}),
    // The facts of this game, stated once. Quote records, point
    // differential, meetings, the line's direction, injuries and
    // quarterbacks from here and from the brief built on it.
    snapshot,
    brief,
    ...(weather ? { weather } : {}),
    // Task 081 §3 — the four named probabilities, labelled, home perspective.
    // Calibrated stays null until an out-of-sample result enables it (Phase 2).
    probabilities: {
      independentHomeBps:
        side === "home" ? analysis.probabilityBps : 10_000 - analysis.probabilityBps,
      marketHomeBps: homeBook,
      // Task 082 — off unless CALIBRATED_FORECAST_WEIGHT is set; display only.
      calibratedHomeBps:
        calibratedWeight === null
          ? null
          : blendBps(
              side === "home" ? analysis.probabilityBps : 10_000 - analysis.probabilityBps,
              homeBook,
              calibratedWeight,
            ),
      calibrationVersion: calibratedWeight === null ? null : calibrationVersion(calibratedWeight),
      // Task 087 (D-134) — with the flag on, Elo runs in shadow mode: its
      // rows live in the forecast ledger (source shadow_elo, 24 h and 1 h
      // checkpoints) and are read only by /api/calibration.shadow. They
      // never appear in the request path and are never the trade-fair number.
      teamStrengthCandidateHomeBps: null,
      teamStrengthStatus:
        env.TEAM_STRENGTH_MODEL_ENABLED === "1"
          ? "shadow mode (Task 087): Elo rows are written to the forecast ledger at the 24 h and 1 h checkpoints and read only by /api/calibration.shadow; not in this response"
          : "off (TEAM_STRENGTH_MODEL_ENABLED unset): offline evaluation only",
      tradeFairHomeBps:
        side === "home" ? analysis.probabilityBps : 10_000 - analysis.probabilityBps,
      tradeFairSource: "independent",
      labels: {
        independent: "Mantua's own estimator, no sportsbook input",
        market: "sportsbook line from the feed, vig removed (reference, not executable)",
        calibrated:
          calibratedWeight === null
            ? "not enabled (CALIBRATED_FORECAST_WEIGHT unset) — Phase 2 of the calibration brief"
            : `log-odds shrinkage toward the market, w = ${String(calibratedWeight)}; display only, never traded`,
        tradeFair: "the probability trading decisions use: independent, by decision",
      },
    },
    bookLine:
      bookBps === null
        ? null
        : {
            impliedProbabilityBps: bookBps,
            gapPoints: Math.round((analysis.probabilityBps - bookBps) / 10) / 10,
            vigRemoved: true,
            method:
              "both moneylines → implied probabilities, normalized to sum to 1 (proportional de-vig); spread → normal CDF (σ 13.5) when no moneyline",
            source:
              "sportsbook line from the feed, vig removed — a reference, NOT a Mantua market price; no trade executes at it",
            capturedAt: null,
          },
    market: market
      ? {
          marketId: market["marketId"],
          outcomeIndex,
          state: market["state"],
          impliedProbabilityBps: price ? price.impliedProbabilityBps : null,
          priceAgeSeconds: price ? price.ageSeconds : null,
          liquidityUsdc: liquidity,
          volume24hUsdc: market["volume24hUsdc"],
        }
      : null,
    analysis,
    // The estimator's own inputs, kept as the registered model takes them
    // and recorded with its forecasts. Shown only while the estimator's
    // number is the one served; never the source of a stated fact.
    ...(production.source === "model" && !storeServed
      ? {
          inputs: { team, opponent, headToHead: h2h, live },
          inputsNote:
            "The estimator's inputs as the registered model takes them. State records, point differential, meetings, injuries and quarterbacks from `snapshot`, not from here.",
        }
      : {}),
    next:
      analysis.suggestedAction.kind === "consider_buy_yes"
        ? {
            tool: "mantua_simulate_trade",
            args: { providerEventId: event.providerEventId, outcomeIndex, direction: "buy" },
            note: "Add the amount the user wants; show the simulation; ask for their explicit confirm.",
          }
        : analysis.suggestedAction.kind === "consider_fade"
          ? {
              tool: "mantua_simulate_trade",
              args: {
                providerEventId: event.providerEventId,
                outcomeIndex: fadeIndex,
                direction: "buy",
              },
              note: "The fade is the other side's YES (or mantua_get_position → sell if the user holds this side).",
            }
          : null,
  };
}

export async function getMarketLiquidity(
  dbx: SportsToolsDb,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const input = parseInput(marketIdInput, raw, "get_market_liquidity");
  const market = await dbx.getMarket(input.marketId);
  if (!market) {
    return {
      status: "not_found",
      note: "No market with this id in the canonical database — take marketIds from get_game.",
    };
  }
  if (market.poolId === null) {
    // Graceful pre-deployment answer: the market row exists but its pool
    // hasn't been seeded on-chain yet.
    return {
      status: "ok",
      marketId: market.marketId,
      state: market.state,
      poolDeployed: false,
      liquidityUsdc: null,
      note: "pool not deployed yet — liquidity is null until the market pool is seeded on-chain",
    };
  }
  const captures = await dbx.listMarketPrices(input.marketId, 25);
  const withDepth = captures.find((c) => c.liquidityRaw !== null);
  if (!withDepth || withDepth.liquidityRaw === null) {
    return {
      status: "ok",
      marketId: market.marketId,
      state: market.state,
      poolDeployed: true,
      liquidityUsdc: null,
      note: `pool is deployed but no depth capture is recorded yet (${NOT_YET_INGESTED})`,
    };
  }
  return {
    status: "ok",
    marketId: market.marketId,
    state: market.state,
    poolDeployed: true,
    liquidityUsdc: Number((Number(withDepth.liquidityRaw) / USDC_DECIMALS).toFixed(6)),
    asOf: withDepth.capturedAt.toISOString(),
  };
}
