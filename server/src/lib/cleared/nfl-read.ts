/**
 * NFL research on data every assistant's model may be given whole (D-204):
 * the schedule, results and team statistics of nflverse, the sportsbook
 * consensus of The Odds API, Polymarket's prices and the National Weather
 * Service. Nothing here reads a table or a feed that ESPN, Sportradar or
 * Kalshi writes to (`events`, `teams`, `injuries`, `market_prices` ...), so
 * a result may go to an AI model without a view. `nfl-read.test.ts` holds
 * the list of tables; adding a source here means adding it to
 * `inference-gate/provenance.ts` too.
 *
 * Every figure is computed here and named, so the model quotes and never
 * works one out.
 */

import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "../../db/client.ts";
import { teamGameStats } from "../../db/schema/historical.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { consensusProbabilities } from "../../db/schema/odds-snapshots.ts";
import { stadiumWeather } from "../home-chat/stadium-weather.ts";
import { TEAM_NAME_KEYS } from "../odds/team-map.ts";
import { nflStandings } from "../season/nfl-tiebreak.ts";
import { NFL_TEAMS } from "../season/playoff-sim-input.ts";
import { easternDate } from "../sports/kickoff-context.ts";
import { headToHeadHistory } from "../sports/known-facts.ts";
import { nflTeamsNamed } from "../sports/nfl-team-words.ts";
import { fetchPolymarketNflGames } from "../sports/polymarket.ts";
import type { VenueGame } from "../sports/prediction-markets.ts";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const GAME_MS = 5 * HOUR_MS;
const RECENT = 5;
const NEXT = 3;

export const CREDIT = {
  nflverse: "Data from nflverse (nflverse.com), licensed under CC BY 4.0.",
  odds: "Sportsbook consensus from The Odds API, with the bookmaker margin removed.",
  polymarket: "Prices from Polymarket.",
  weather: "Forecast from the US National Weather Service.",
} as const;

const TITLE = (s: string): string =>
  s.replace(/(^|[ .])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
/** Code → the franchise's name today: the first name listed that is not a former one. */
const NAMES: ReadonlyMap<string, string> = (() => {
  const former = /oakland|san diego|st\.? louis|football team|redskins/;
  const m = new Map<string, string>();
  for (const [name, code] of Object.entries(TEAM_NAME_KEYS))
    if (!former.test(name) && !m.has(code)) m.set(code, TITLE(name));
  return m;
})();
const codeOf = (key: string): string => key.replace(/^nfl:/, "");
const nameOf = (key: string): string => NAMES.get(codeOf(key)) ?? codeOf(key);
const round = (n: number, d = 1): number => Math.round(n * 10 ** d) / 10 ** d;
const pct = (p: number): number => round(p * 100);
/** Said with its sign, so a percentage in an answer can be checked against it. */
const said = (n: number): string => `${String(n)}%`;
const EASTERN = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
/** "Sunday, January 3, 2027 at 1:00 PM ET" */
const when = (d: Date): string => `${EASTERN.format(d)} ET`;

type Game = typeof canonicalGames.$inferSelect;
interface Line {
  asOf: Date;
  homeProb: number;
  bookCount: number;
}

export interface ReadDeps {
  polymarket?: () => Promise<VenueGame[]>;
  weather?: typeof stadiumWeather;
}

const played = (g: Game): g is Game & { homeScore: number; awayScore: number } =>
  g.homeScore !== null && g.awayScore !== null;
const post = (g: Game): boolean => g.seasonType !== "REG";
const seasonNow = async (db: DB): Promise<number | null> =>
  (
    await db
      .select({ season: canonicalGames.season })
      .from(canonicalGames)
      .orderBy(desc(canonicalGames.season))
      .limit(1)
  )[0]?.season ?? null;

async function lines(db: DB, ids: readonly string[]): Promise<Map<string, Line[]>> {
  const out = new Map<string, Line[]>();
  if (ids.length === 0) return out;
  const c = consensusProbabilities;
  const rows = await db
    .select({ id: c.canonicalGameId, asOf: c.asOf, homeProb: c.homeProb, bookCount: c.bookCount })
    .from(c)
    .where(
      and(
        inArray(c.canonicalGameId, [...ids]),
        eq(c.provider, "the-odds-api"),
        eq(c.aggregateMethod, "median"),
        eq(c.noVigMethod, "proportional"),
        sql`${c.asOf} < ${c.kickoffAt}`,
      ),
    )
    .orderBy(asc(c.asOf));
  for (const r of rows)
    out.set(r.id, [
      ...(out.get(r.id) ?? []),
      { asOf: r.asOf, homeProb: Number(r.homeProb), bookCount: r.bookCount },
    ]);
  return out;
}

/** The consensus as both teams' percentages, and how far it has moved. */
function lineOf(g: Game, rows: readonly Line[] | undefined) {
  const last = rows?.at(-1);
  const first = rows?.[0];
  if (!last || !first) return null;
  const home = nameOf(g.homeTeamKey);
  const away = nameOf(g.awayTeamKey);
  const moved = round(pct(last.homeProb) - pct(first.homeProb));
  return {
    winPercent: {
      [home]: said(pct(last.homeProb)),
      [away]: said(round(100 - pct(last.homeProb))),
    },
    sportsbooks: last.bookCount,
    asOf: when(last.asOf),
    firstRecorded: {
      asOf: when(first.asOf),
      winPercent: {
        [home]: said(pct(first.homeProb)),
        [away]: said(round(100 - pct(first.homeProb))),
      },
    },
    movement:
      moved === 0
        ? "no change since it was first recorded"
        : `moved ${String(Math.abs(moved))} points toward the ${moved > 0 ? home : away} since it was first recorded`,
  };
}

/** Polymarket's own pairing and kickoff, matched to the schedule's game. */
function venueOf(g: Game, venue: readonly VenueGame[]) {
  const home = codeOf(g.homeTeamKey);
  const away = codeOf(g.awayTeamKey);
  const v = venue.find((x) => {
    const [a] = nflTeamsNamed(x.awayLabel);
    const [h] = nflTeamsNamed(x.homeLabel);
    return (
      [a, h].sort().join() === [away, home].sort().join() &&
      x.gameStartUtc !== null &&
      Math.abs(Date.parse(x.gameStartUtc) - g.kickoffAt.getTime()) < DAY_MS
    );
  });
  if (!v) return null;
  const same = nflTeamsNamed(v.homeLabel)[0] === home;
  const [homeBps, awayBps] = same ? [v.homeBps, v.awayBps] : [v.awayBps, v.homeBps];
  return {
    winPercent: {
      [nameOf(g.homeTeamKey)]: said(round(homeBps / 100)),
      [nameOf(g.awayTeamKey)]: said(round(awayBps / 100)),
    },
    liquidityUsd: v.liquidityUsd === null ? null : Math.round(v.liquidityUsd),
    volumeUsd: v.volumeUsd === null ? null : Math.round(v.volumeUsd),
    updatedAt: v.updatedAt,
    url: v.url,
  };
}

async function polymarket(deps: ReadDeps): Promise<VenueGame[] | null> {
  try {
    return await (deps.polymarket ?? cachedPolymarket)();
  } catch {
    return null;
  }
}
let kept: { at: number; games: Promise<VenueGame[]> } | null = null;
function cachedPolymarket(): Promise<VenueGame[]> {
  if (kept === null || Date.now() - kept.at > 60_000) {
    const games = fetchPolymarketNflGames();
    kept = { at: Date.now(), games };
    games.catch(() => {
      kept = null;
    });
  }
  return kept.games;
}

/** One game in words and figures, for a list. */
const gameRow = (
  g: Game,
  now: number,
  line: Map<string, Line[]>,
  venue: readonly VenueGame[] | null,
) => ({
  week: g.week,
  ...(post(g) ? { playoffs: true } : {}),
  home: nameOf(g.homeTeamKey),
  away: nameOf(g.awayTeamKey),
  ...(g.neutralSite ? { neutralSite: true } : {}),
  kickoff: when(g.kickoffAt),
  ...(played(g)
    ? {
        result: `${nameOf(g.homeTeamKey)} ${String(g.homeScore)}, ${nameOf(g.awayTeamKey)} ${String(g.awayScore)}`,
      }
    : {
        status:
          g.kickoffAt.getTime() > now
            ? "not started"
            : "kicked off; the final score is not recorded yet",
      }),
  sportsbookConsensus: lineOf(g, line.get(g.gameId)),
  ...(venue === null || played(g) ? {} : { polymarket: venueOf(g, venue) }),
});

type Standing = ReturnType<typeof nflStandings>[number];
const standingsOf = (games: readonly Game[]): Standing[] =>
  nflStandings(
    NFL_TEAMS,
    games
      .filter((g) => !post(g))
      .flatMap((g) =>
        played(g)
          ? [
              {
                home: g.homeTeamKey,
                away: g.awayTeamKey,
                homeScore: g.homeScore,
                awayScore: g.awayScore,
              },
            ]
          : [],
      ),
  );
const recordText = (s: Pick<Standing, "wins" | "losses" | "ties">): string =>
  `${String(s.wins)}-${String(s.losses)}${s.ties > 0 ? `-${String(s.ties)}` : ""}`;

/** nflverse column → what it is called, a game's average. */
const STATS: readonly (readonly [string, string])[] = [
  ["passing_yards", "passing yards"],
  ["rushing_yards", "rushing yards"],
  ["passing_epa", "passing expected points added"],
  ["rushing_epa", "rushing expected points added"],
  ["passing_interceptions", "interceptions thrown"],
  ["sacks_suffered", "sacks taken"],
];

/** A team's averages a game this regular season, and what its opponents averaged against it. */
async function statistics(db: DB, code: string, season: number) {
  const t = teamGameStats;
  const rows = await db
    .select({
      game: t.providerGameId,
      team: t.teamAbbreviation,
      scored: t.teamScore,
      stats: t.stats,
    })
    .from(t)
    .where(
      and(
        // This table holds other leagues from other sources: the source is always named.
        eq(t.sourceId, "nflverse"),
        eq(t.leagueSlug, "nfl"),
        eq(t.season, season),
        eq(t.seasonType, "regular"),
      ),
    );
  const mine = (r: (typeof rows)[number]): boolean => nflTeamsNamed(r.team ?? "")[0] === code;
  const games = new Set(rows.filter(mine).map((r) => r.game));
  if (games.size === 0) return null;
  const mean = (of: typeof rows) => {
    const out: Record<string, number> = {
      "points a game": round(of.reduce((n, r) => n + r.scored, 0) / of.length),
    };
    for (const [key, label] of STATS) {
      const values = of
        .map((r) => (r.stats as Record<string, unknown> | null)?.[key])
        .filter((v): v is number => typeof v === "number");
      // An average over some of the games would not be the season's.
      if (values.length === of.length)
        out[`${label} a game`] = round(values.reduce((a, b) => a + b, 0) / values.length);
    }
    return out;
  };
  const own = rows.filter(mine);
  const against = rows.filter((r) => games.has(r.game) && !mine(r));
  return {
    games: games.size,
    offense: mean(own),
    ...(against.length === own.length ? { allowed: mean(against) } : {}),
  };
}

export const researchInput = z
  .object({
    team: z.string().trim().min(2).max(60),
    opponent: z.string().trim().min(2).max(60).optional(),
  })
  .strict();
export const weekInput = z.object({ week: z.number().int().min(1).max(22).optional() }).strict();
export const standingsInput = z.object({}).strict();

const unknownTeam = (words: string) => {
  const fits = nflTeamsNamed(words);
  return fits.length === 1
    ? null
    : {
        status: "not_found" as const,
        note:
          fits.length === 0
            ? `"${words}" is not an NFL team Mantua knows.`
            : `"${words}" fits more than one NFL team: ${fits.map((c) => nameOf(c)).join(", ")}.`,
      };
};
const NO_DATA = {
  status: "unavailable" as const,
  note: "Mantua holds no NFL schedule right now.",
};
const LIMITS =
  "Regular season and playoffs only. No live scores, injuries, lineups or player statistics: those are in Mantua's other reads.";

/** One team, and its next game or its game with a named opponent. */
export async function nflResearch(
  db: DB,
  raw: z.infer<typeof researchInput>,
  now: number,
  deps: ReadDeps = {},
) {
  const input = researchInput.parse(raw);
  const wrong =
    unknownTeam(input.team) ?? (input.opponent === undefined ? null : unknownTeam(input.opponent));
  if (wrong) return wrong;
  const code = nflTeamsNamed(input.team)[0];
  const season = await seasonNow(db);
  if (season === null) return NO_DATA;
  const all = await db
    .select()
    .from(canonicalGames)
    .where(eq(canonicalGames.season, season))
    .orderBy(asc(canonicalGames.kickoffAt));
  const key = `nfl:${code}`;
  const of = (k: string): Game[] => all.filter((g) => g.homeTeamKey === k || g.awayTeamKey === k);
  const other = (g: Game, k: string): string =>
    g.homeTeamKey === k ? g.awayTeamKey : g.homeTeamKey;
  const named = input.opponent === undefined ? null : `nfl:${nflTeamsNamed(input.opponent)[0]}`;
  if (named === key)
    return { status: "not_found" as const, note: "Name two different teams for a matchup." };
  // A game that kicked off without a recorded score is over after five hours.
  const ahead = of(key).filter((g) => !played(g) && g.kickoffAt.getTime() > now - GAME_MS);
  const game = named === null ? ahead[0] : ahead.find((g) => other(g, key) === named);
  const rival = named ?? (game === undefined ? null : other(game, key));
  const listed = ahead.slice(0, NEXT);
  const [line, venue] = await Promise.all([
    lines(db, [...new Set([...listed, ...(game ? [game] : [])].map((g) => g.gameId))]),
    polymarket(deps),
  ]);
  const table = standingsOf(all);
  const side = async (k: string) => {
    const s = table.find((x) => x.id === k);
    const done = of(k).filter(played);
    return {
      team: nameOf(k),
      record: s === undefined ? null : recordText(s),
      division: s?.division ?? null,
      divisionRank: s?.divisionRank ?? null,
      conferenceRank: s?.conferenceRank ?? null,
      pointDifferential: s === undefined ? null : s.pointsFor - s.pointsAgainst,
      lastGames: done
        .slice(-RECENT)
        .reverse()
        .map((g) => {
          const home = g.homeTeamKey === k;
          const [us, them] = home ? [g.homeScore, g.awayScore] : [g.awayScore, g.homeScore];
          return {
            week: g.week,
            ...(post(g) ? { playoffs: true } : {}),
            date: easternDate(g.kickoffAt),
            opponent: nameOf(other(g, k)),
            at: g.neutralSite ? "neutral site" : home ? "home" : "away",
            result: `${us > them ? "won" : us < them ? "lost" : "tied"} ${String(us)}-${String(them)}`,
          };
        }),
      averages: await statistics(db, codeOf(k), season),
    };
  };
  const [team, opponent, meetings, weather] = await Promise.all([
    side(key),
    rival === null ? null : side(rival),
    rival === null ? null : headToHead(db, code, codeOf(rival)),
    game === undefined || game.neutralSite
      ? null
      : (deps.weather ?? stadiumWeather)(
          nameOf(game.homeTeamKey),
          easternDate(game.kickoffAt),
          now,
        ).then(
          (w) => ({ status: w.status, text: w.text }),
          () => null,
        ),
  ]);
  return {
    status: "ok" as const,
    season,
    team,
    opponent,
    nextGame: game === undefined ? null : gameRow(game, now, line, venue),
    ...(game === undefined && named !== null
      ? { matchup: "These teams have no game left on this season's recorded schedule." }
      : {}),
    laterGames: listed.filter((g) => g !== game).map((g) => gameRow(g, now, line, null)),
    headToHead: meetings,
    weather,
    ...(venue === null ? { polymarket: "Polymarket did not answer just now." } : {}),
    limits: LIMITS,
    sources: [
      CREDIT.nflverse,
      CREDIT.odds,
      CREDIT.polymarket,
      ...(weather?.status === "forecast" ? [CREDIT.weather] : []),
    ],
  };
}

/** Every meeting since 1999: the generated nflverse file, then the stored schedule's later finals. */
async function headToHead(db: DB, a: string, b: string): Promise<string | null> {
  const g = canonicalGames;
  const rows = await db
    .select()
    .from(g)
    .where(
      or(
        and(eq(g.homeTeamKey, `nfl:${a}`), eq(g.awayTeamKey, `nfl:${b}`)),
        and(eq(g.homeTeamKey, `nfl:${b}`), eq(g.awayTeamKey, `nfl:${a}`)),
      ),
    );
  const history = headToHeadHistory(
    { code: a, name: nameOf(a) },
    { code: b, name: nameOf(b) },
    rows.filter(played).map((r) => {
      const home = r.homeTeamKey === `nfl:${a}`;
      return {
        startsAt: r.kickoffAt,
        teamAtHome: home,
        teamScore: home ? r.homeScore : r.awayScore,
        opponentScore: home ? r.awayScore : r.homeScore,
        playoff: post(r),
      };
    }),
  );
  return history?.text ?? null;
}

/** Every game of one week, with the line, Polymarket and the results. */
export async function nflWeek(
  db: DB,
  raw: z.infer<typeof weekInput>,
  now: number,
  deps: ReadDeps = {},
) {
  const input = weekInput.parse(raw);
  const season = await seasonNow(db);
  if (season === null) return NO_DATA;
  const all = await db
    .select()
    .from(canonicalGames)
    .where(eq(canonicalGames.season, season))
    .orderBy(asc(canonicalGames.kickoffAt));
  const week =
    input.week ??
    (all.find((g) => g.kickoffAt.getTime() > now - GAME_MS && !played(g)) ?? all.at(-1))?.week;
  const games = all.filter((g) => g.week === week);
  if (games.length === 0)
    return {
      status: "not_found" as const,
      note: `No games are recorded for week ${String(week)}.`,
    };
  const [line, venue] = await Promise.all([
    lines(
      db,
      games.map((g) => g.gameId),
    ),
    polymarket(deps),
  ]);
  return {
    status: "ok" as const,
    season,
    week,
    games: games.map((g) => gameRow(g, now, line, venue)),
    ...(venue === null ? { polymarket: "Polymarket did not answer just now." } : {}),
    limits: LIMITS,
    sources: [CREDIT.nflverse, CREDIT.odds, CREDIT.polymarket],
  };
}

/** The table, by division, from the recorded results and the league's own tiebreaks. */
export async function nflTable(db: DB) {
  const season = await seasonNow(db);
  if (season === null) return NO_DATA;
  const games = await db.select().from(canonicalGames).where(eq(canonicalGames.season, season));
  const rows = standingsOf(games).sort(
    (a, b) => a.division.localeCompare(b.division) || a.divisionRank - b.divisionRank,
  );
  return {
    status: "ok" as const,
    season,
    teams: rows.map((s) => ({
      team: nameOf(s.id),
      division: s.division,
      divisionRank: s.divisionRank,
      conferenceRank: s.conferenceRank,
      record: recordText(s),
      pointsFor: s.pointsFor,
      pointsAgainst: s.pointsAgainst,
      pointDifferential: s.pointsFor - s.pointsAgainst,
    })),
    note: "Regular season results as recorded. Mantua orders the table itself, so an official tiebreak may differ.",
    sources: [CREDIT.nflverse],
  };
}

export const CLEARED_NFL_TOOLS = [
  {
    name: "nfl_research",
    description:
      "NFL research on one team, or a matchup when an opponent is given: both records, division rank, recent results, season averages on offense and defense, the next game with the sportsbook consensus, how it moved and Polymarket's price, every meeting since 1999, and the weather. You are given the whole result and may discuss all of it. Call it first for any NFL team or game.",
    input: researchInput,
    run: (db: DB, input: unknown, now: number, deps?: ReadDeps) =>
      nflResearch(db, researchInput.parse(input), now, deps),
  },
  {
    name: "nfl_week",
    description:
      "Every NFL game of one week (the current week by default): kickoff, sportsbook consensus and its movement, Polymarket's price, final scores. You are given the whole result and may discuss all of it. Call it first for a question about the NFL slate, the week or the biggest differences between prices.",
    input: weekInput,
    run: (db: DB, input: unknown, now: number, deps?: ReadDeps) =>
      nflWeek(db, weekInput.parse(input), now, deps),
  },
  {
    name: "nfl_table",
    description:
      "The NFL standings by division: records, ranks, points for and against. You are given the whole result and may discuss all of it.",
    input: standingsInput,
    run: (db: DB) => nflTable(db),
  },
] as const;
