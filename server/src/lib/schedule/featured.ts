/**
 * The home page's Featured Matchup: one game a day, chosen from every
 * league with a game on the reader's day, the NFL included, by what the
 * stored data says about each game. Apart from the owner's league order
 * (LEAGUE_FIRST, 2026-12-14), no league is preferred by name and no
 * matchup is written in: a game is chosen only for what it carries.
 *
 * The order, as the owner set it (2026-12-14):
 *  1. Nationally televised in the evening (Eastern): the designated
 *     primetime game. When there is one, only those games are considered.
 *  2. Playoff and championship games (the feed's event name).
 *  3. Games inside one division or conference (the stored standings): the
 *     nearest the data comes to a rivalry, said as such and not as one.
 *  4. Ranked teams: a national poll (college) or the top of a table.
 *  5. Trading on Mantua's own market for the game, only when there has been
 *     enough of it to mean something.
 *
 * Facts only: no probability, price or pick is read or returned.
 */
import { sanitizeProviderString } from "../sports/public-slate.ts";
import { LEAGUE_REGISTRY } from "./registry.ts";
import type { LeagueStandings } from "./standings.ts";

/** One game on the day, as the read returns it. */
export interface FeaturedCandidate {
  leagueId: string;
  providerEventId: string;
  startsAt: Date;
  status: string;
  homeTeam: string;
  awayTeam: string;
  homeAbbreviation: string | null;
  awayAbbreviation: string | null;
  homeLogo: string | null;
  awayLogo: string | null;
  homeRank: number | null;
  awayRank: number | null;
  broadcast: string | null;
  eventNote: string | null;
  neutralSite: boolean | null;
  venueName: string | null;
  homeScore: number | null;
  awayScore: number | null;
  liveDetail: string | null;
  /** D-183 — a schedule league's game with its moneyline markets created
   *  (read from the markets table). The NFL needs none: its league flag says. */
  hasMarket?: boolean;
}

/** Trading on a game's market in the last 24 hours (Task 050's read). */
export interface FeaturedTrading {
  fills24h: number;
  volume24hRaw: bigint;
}

/** Why a game was chosen, in the order the card shows them. */
export type FeaturedReason =
  | "primetime"
  | "national_tv"
  | "championship"
  | "playoff"
  | "same_group"
  | "both_ranked"
  | "ranked"
  | "top_of_table"
  | "most_traded";

export interface FeaturedSide {
  name: string;
  abbreviation: string | null;
  logo: string | null;
  rank?: number;
  score?: number;
  /** The team's record in its stored table ("21-5", "10-4-1"), when stored. */
  record?: string;
}

export interface FeaturedMatchup {
  league: string;
  displayName: string;
  /** Whether Mantua runs markets on the league (the NFL today). */
  marketsEnabled: boolean;
  providerEventId: string;
  /** ISO 8601 UTC. */
  startsAt: string;
  status: "scheduled" | "in_progress";
  home: FeaturedSide;
  away: FeaturedSide;
  broadcast?: string;
  event?: string;
  neutralSite?: boolean;
  venue?: string;
  liveDetail?: string;
  /** The group both teams share, when that is a reason. */
  group?: string;
  reasons: FeaturedReason[];
}

/**
 * The owner's league order (2026-12-14, verbatim: "If its Sunday, Monday or
 * Thursday a NFL should always be the individual matchup shown during
 * football season, and then a NBA game should be the individual matchup
 * shown during basketbal season"). The first entry with a game still to
 * come or being played on the reader's day, on one of its weekdays, is the
 * only league considered; the usual scoring picks the game inside it. A
 * game on the day is what "in season" means here. With none, every league
 * is considered as before. Weekdays: 0 Sunday … 6 Saturday, Eastern.
 */
export const LEAGUE_FIRST: readonly { league: string; weekdays: readonly number[] }[] = [
  { league: "nfl", weekdays: [0, 1, 4] },
  { league: "nba", weekdays: [0, 1, 2, 3, 4, 5, 6] },
];

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** The reader's weekday, read at midday of their day on the Eastern clock,
 *  so any reader within twelve hours of New York gets their own day. */
export function readerWeekday(dayStart: number): number {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
  }).format(new Date(dayStart + 12 * 60 * 60 * 1000));
  return WEEKDAY[name] ?? 0;
}

function leagueFirst(
  games: readonly FeaturedCandidate[],
  dayStart: number | undefined,
): readonly FeaturedCandidate[] {
  if (dayStart === undefined) return games;
  const weekday = readerWeekday(dayStart);
  for (const rule of LEAGUE_FIRST) {
    if (!rule.weekdays.includes(weekday)) continue;
    const inLeague = games.filter((g) => g.leagueId === rule.league);
    if (inLeague.length > 0) return inLeague;
  }
  return games;
}

/** Fills in a day before a market's trading counts as a reason. */
export const MIN_FILLS_FOR_TRADING = 5;
/** Evening, Eastern: from 7 PM to 11:59 PM. */
const PRIMETIME_FROM_HOUR = 19;
const PRIMETIME_TO_HOUR = 24;
/** A table place this high counts as the top of a table. */
const TOP_OF_TABLE = 3;

const CHAMPIONSHIP =
  /\b(final|finals|championship|title game|super bowl|world series|cup final)\b/i;
const PLAYOFF =
  /\b(playoffs?|play-in|postseason|bowl|semifinals?|quarterfinals?|knockout|round of \d+|wild card|divisional round|conference (?:final|championship|semifinal)|first round|second round|leg)\b/i;
/** "Final Four" and "Semifinal" are playoffs, not the final itself. */
const NOT_THE_FINAL = /\b(semi-?finals?|quarter-?finals?|final four|round of)\b/i;

function easternHour(at: Date): number {
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    hourCycle: "h23",
  }).format(at);
  return Number(hour);
}

/**
 * P89: a shared conference table (NBA, NHL, MLB) is too wide to stand for a
 * rivalry; their rows carry a division, and only the same division counts.
 * A table whose rows carry none (a college conference) counts as itself.
 */
function divisionOf(
  standings: LeagueStandings | undefined,
  table: string,
  game: Pick<FeaturedCandidate, "homeTeam" | "awayTeam">,
): { name: string; size: number } | null {
  const rows = standings?.groups.find((g) => g.name === table)?.rows ?? [];
  const home = rows.find((r) => r.team === game.homeTeam);
  const away = rows.find((r) => r.team === game.awayTeam);
  const hd = home?.division ?? undefined;
  const ad = away?.division ?? undefined;
  if (hd === undefined && ad === undefined) return { name: table, size: rows.length };
  if (hd === undefined || hd !== ad) return null;
  return { name: hd, size: rows.filter((r) => r.division === hd).length };
}

/** The groups a team sits in across a league's stored tables (not polls). */
function groupsOf(standings: LeagueStandings | undefined, team: string): Map<string, number> {
  const out = new Map<string, number>();
  if (!standings) return out;
  for (const g of standings.groups) {
    if (g.kind === "ranking") continue;
    const row = g.rows.find((r) => r.team === team);
    if (row) out.set(g.name, row.rank);
  }
  return out;
}

interface Scored {
  game: FeaturedCandidate;
  reasons: FeaturedReason[];
  score: number;
  primetime: boolean;
  networks: number;
  group?: string;
}

function scoreGame(
  game: FeaturedCandidate,
  standings: LeagueStandings | undefined,
  trading: FeaturedTrading | undefined,
  tradingRank: number | null,
): Scored {
  const reasons: FeaturedReason[] = [];
  let score = 0;
  const networks = game.broadcast
    ? game.broadcast.split(",").filter((n) => n.trim() !== "").length
    : 0;
  const hour = easternHour(game.startsAt);
  const evening = hour >= PRIMETIME_FROM_HOUR && hour < PRIMETIME_TO_HOUR;
  const primetime = networks > 0 && evening;
  if (primetime) {
    reasons.push("primetime");
    score += 40;
  } else if (networks > 0) {
    reasons.push("national_tv");
    score += 20;
  }

  const note = game.eventNote ?? "";
  if (CHAMPIONSHIP.test(note) && !NOT_THE_FINAL.test(note)) {
    reasons.push("championship");
    score += 60;
  } else if (PLAYOFF.test(note) || NOT_THE_FINAL.test(note)) {
    reasons.push("playoff");
    score += 45;
  }

  const homeGroups = groupsOf(standings, game.homeTeam);
  const awayGroups = groupsOf(standings, game.awayTeam);
  // The smallest group both share: a division before a conference.
  let shared: { name: string; size: number } | undefined;
  for (const [name] of homeGroups) {
    if (!awayGroups.has(name)) continue;
    const size = standings?.groups.find((g) => g.name === name)?.rows.length ?? 0;
    if (!shared || size < shared.size) shared = { name, size };
  }
  // Every team in a one-table league shares it: that says nothing.
  const tables = standings?.groups.filter((g) => g.kind !== "ranking").length ?? 0;
  shared =
    shared && tables > 1 ? (divisionOf(standings, shared.name, game) ?? undefined) : undefined;
  if (shared) {
    reasons.push("same_group");
    score += 15;
  }

  if (game.homeRank !== null && game.awayRank !== null) {
    reasons.push("both_ranked");
    score += 20 + Math.round((50 - game.homeRank - game.awayRank) / 4);
  } else if (game.homeRank !== null || game.awayRank !== null) {
    reasons.push("ranked");
    score += 6;
  } else {
    const best = (groups: Map<string, number>) => Math.min(Infinity, ...groups.values());
    if (best(homeGroups) <= TOP_OF_TABLE && best(awayGroups) <= TOP_OF_TABLE) {
      reasons.push("top_of_table");
      score += 12;
    }
  }

  if (trading && trading.fills24h >= MIN_FILLS_FOR_TRADING && tradingRank !== null) {
    reasons.push("most_traded");
    score += Math.max(0, 10 - tradingRank * 3);
  }
  return {
    game,
    reasons,
    score,
    primetime,
    networks,
    ...(shared ? { group: shared.name } : {}),
  };
}

/**
 * The day's Featured Matchup, or null when no game is still to come or
 * being played. Primetime games are considered first; without one, every
 * game is. Ties go to more national networks, then the later start (the
 * evening game), then the event id, so the choice is stable.
 */
export function pickFeatured(
  candidates: readonly FeaturedCandidate[],
  standings: ReadonlyMap<string, LeagueStandings>,
  trading: ReadonlyMap<string, FeaturedTrading>,
  /** Start of the reader's day (ms); its weekday decides the league order. */
  dayStart?: number,
): FeaturedMatchup | null {
  const all = candidates.filter((g) => g.status === "scheduled" || g.status === "in_progress");
  if (all.length === 0) return null;
  const open = leagueFirst(all, dayStart);
  const traded = open
    .filter((g) => (trading.get(g.providerEventId)?.fills24h ?? 0) >= MIN_FILLS_FOR_TRADING)
    .sort((a, b) => {
      const va = trading.get(a.providerEventId)?.volume24hRaw ?? 0n;
      const vb = trading.get(b.providerEventId)?.volume24hRaw ?? 0n;
      return vb > va ? 1 : vb < va ? -1 : 0;
    })
    .map((g) => g.providerEventId);
  const scored = open.map((g) => {
    const at = traded.indexOf(g.providerEventId);
    return scoreGame(
      g,
      standings.get(g.leagueId),
      trading.get(g.providerEventId),
      at < 0 ? null : at,
    );
  });
  const primetime = scored.filter((s) => s.primetime);
  const pool = primetime.length > 0 ? primetime : scored;
  pool.sort(
    (a, b) =>
      b.score - a.score ||
      b.networks - a.networks ||
      b.game.startsAt.getTime() - a.game.startsAt.getTime() ||
      a.game.providerEventId.localeCompare(b.game.providerEventId),
  );
  const best = pool.at(0);
  if (!best) return null;
  return toMatchup(best, standings.get(best.game.leagueId));
}

/** A team's record from its league's stored tables (never the poll). */
function recordOf(standings: LeagueStandings | undefined, team: string): string | null {
  for (const g of standings?.groups ?? []) {
    if (g.kind === "ranking") continue;
    const row = g.rows.find((r) => r.team === team);
    if (row?.record) return sanitizeProviderString(row.record).slice(0, 16);
  }
  return null;
}

function side(
  name: string,
  abbreviation: string | null,
  logo: string | null,
  rank: number | null,
  score: number | null,
  live: boolean,
  record: string | null,
): FeaturedSide {
  return {
    name: sanitizeProviderString(name).slice(0, 64),
    abbreviation: abbreviation ? sanitizeProviderString(abbreviation).slice(0, 8) : null,
    logo,
    ...(rank !== null && rank >= 1 && rank <= 25 ? { rank } : {}),
    ...(live && score !== null ? { score } : {}),
    ...(record ? { record } : {}),
  };
}

function toMatchup(
  { game, reasons, group }: Scored,
  standings: LeagueStandings | undefined,
): FeaturedMatchup {
  const league = LEAGUE_REGISTRY.find((l) => l.leagueId === game.leagueId);
  const live = game.status === "in_progress";
  return {
    league: game.leagueId,
    displayName: league?.displayName ?? game.leagueId,
    marketsEnabled: (league?.marketsEnabled ?? false) || game.hasMarket === true,
    providerEventId: game.providerEventId,
    startsAt: game.startsAt.toISOString(),
    status: live ? "in_progress" : "scheduled",
    home: side(
      game.homeTeam,
      game.homeAbbreviation,
      game.homeLogo,
      game.homeRank,
      game.homeScore,
      live,
      recordOf(standings, game.homeTeam),
    ),
    away: side(
      game.awayTeam,
      game.awayAbbreviation,
      game.awayLogo,
      game.awayRank,
      game.awayScore,
      live,
      recordOf(standings, game.awayTeam),
    ),
    ...(game.broadcast ? { broadcast: sanitizeProviderString(game.broadcast).slice(0, 64) } : {}),
    ...(game.eventNote ? { event: sanitizeProviderString(game.eventNote).slice(0, 96) } : {}),
    ...(game.neutralSite === true ? { neutralSite: true } : {}),
    ...(game.neutralSite === true && game.venueName
      ? { venue: sanitizeProviderString(game.venueName).slice(0, 64) }
      : {}),
    ...(live && game.liveDetail
      ? { liveDetail: sanitizeProviderString(game.liveDetail).slice(0, 32) }
      : {}),
    ...(group ? { group: sanitizeProviderString(group).slice(0, 48) } : {}),
    reasons,
  };
}
