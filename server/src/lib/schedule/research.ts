/**
 * The Research read for a schedule league's market (D-183, multisport
 * market parity): what the market page's Research section and the Sports
 * Agent's `mantua_analyze_market` return for a game outside the NFL.
 *
 * No Mantua model covers these leagues, so there is no Mantua probability
 * here and none is invented. What there is: the side's own market price
 * (its pool), the sportsbook line the market opened from (vig removed),
 * and the facts the stored games hold (recent results, stored record,
 * table place, the two sides' meetings, the venue). That is also what the
 * NFL serves while its kill switch stands (D-178): the market's number,
 * labelled as the market's.
 *
 * A soccer game has three markets (D-183): the home side, the away side
 * and the Draw. The Draw's read carries both sides' facts.
 *
 * Pure: the store (research-store.ts) reads the rows, this arranges them.
 */
import type { FactsSide, GameFacts, TeamResult } from "./game-facts.ts";
import type { GameWeather } from "../weather/game-weather.ts";

export type ResearchSide = "home" | "away" | "draw";

export interface ScheduleResearchInput {
  league: string;
  /** "Premier League", "NBA": how the league is named in sentences. */
  leagueName: string;
  providerEventId: string;
  outcomeIndex: 0 | 1 | 2;
  /** True when the league's games carry a Draw market (soccer). */
  threeWay: boolean;
  status: string;
  /** ms epoch. */
  startsAt: number;
  home: { name: string; abbreviation: string | null };
  away: { name: string; abbreviation: string | null };
  homeScore: number | null;
  awayScore: number | null;
  /** This side's market, when one exists. */
  market: {
    marketId: string;
    impliedProbabilityBps: number | null;
    ageSeconds: number | null;
    liquidityUsdc: number | null;
  } | null;
  /** The stored sportsbook line for the game, vig removed. */
  line: { homeBps: number; drawBps: number | null; book: string | null } | null;
  facts: GameFacts | null;
  /** The weather read (game-weather.ts); null when none was read. */
  weather?: GameWeather | null;
}

/** The weather as the read carries it: context, never a number on the game. */
export interface ScheduleWeather {
  status: GameWeather["status"];
  text: string;
  flags: string[];
  material: boolean;
  source: string | null;
  note: string;
}

export interface ScheduleResearch {
  status: "ok";
  /** Tells the page and the agent this read carries no model probability. */
  kind: "schedule";
  league: string;
  providerEventId: string;
  outcomeIndex: 0 | 1 | 2;
  side: ResearchSide;
  /** The side analysed: a team's name, or "Draw". */
  team: string;
  /** The other side, or for the Draw the matchup "Home v Away". */
  opponent: string;
  market: {
    marketId: string;
    impliedProbabilityBps: number | null;
    ageSeconds: number | null;
    liquidityUsdc: number | null;
  } | null;
  /** The sportsbook's probability for this side, vig removed. */
  book: { probabilityBps: number; name: string | null } | null;
  /** The live score, home first, while the game is in play. */
  live: { homeScore: number; awayScore: number } | null;
  /** Plain sentences, each a stored fact. Empty when nothing is stored. */
  facts: string[];
  /** The forecast over the game's hours, indoors, or why there is none;
   *  null when the weather was not read (a game over, or no reader). */
  weather: ScheduleWeather | null;
  /** Always said: what this read is and is not. */
  note: string;
  /** For the agent: how to relay it and what to pass to a trade. */
  next: string;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** "12 Apr 2026", in UTC so the text never depends on the server's zone. */
export function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getUTCDate())} ${MONTHS[d.getUTCMonth()] ?? ""} ${String(d.getUTCFullYear())}`;
}

function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${String(n)}th`;
  switch (n % 10) {
    case 1:
      return `${String(n)}st`;
    case 2:
      return `${String(n)}nd`;
    case 3:
      return `${String(n)}rd`;
    default:
      return `${String(n)}th`;
  }
}

/** "W W D L W" — the stored results, most recent first. */
export function formLine(recent: readonly TeamResult[]): string {
  return recent.map((r) => r.outcome).join(" ");
}

/** One side's sentences: recent results, stored record, table place. */
function sideFacts(name: string, side: FactsSide, threeWay: boolean): string[] {
  const out: string[] = [];
  const last = side.recent.at(-1);
  if (side.recent.length > 0 && last) {
    out.push(
      `${name}'s last ${String(side.recent.length)} stored results, latest first: ${formLine(side.recent)} (since ${shortDate(last.date)}).`,
    );
  }
  if (side.record) {
    const r = side.record;
    const counts =
      threeWay || r.draws > 0
        ? `${String(r.wins)} won, ${String(r.draws)} drawn, ${String(r.losses)} lost`
        : `${String(r.wins)} won, ${String(r.losses)} lost`;
    out.push(
      `${name} in stored games this season: ${counts} (since ${shortDate(r.since)}; not proven to be every game).`,
    );
  }
  const s = side.standing;
  if (s && s.place !== null) {
    const table = s.group ? ` of ${s.group}` : "";
    const points = s.points === null ? "" : `, ${String(s.points)} points`;
    const record = s.record ? `, ${s.record}` : "";
    out.push(
      `${name} sit ${ordinal(s.place)} of ${String(s.of)}${table}${record}${points} (${s.season} table).`,
    );
  }
  if (s?.ranking) {
    out.push(`${name} are ranked ${String(s.ranking.place)} in the ${s.ranking.poll}.`);
  }
  return out;
}

/** "Arsenal 2-1 Bournemouth (12 Apr 2026)" from the home side's view. */
function meetingText(m: TeamResult, homeName: string, awayName: string): string {
  // A meeting is stored from the card's home side's point of view; say it
  // with the side that was at home in that game first.
  const left = m.home ? homeName : awayName;
  const right = m.home ? awayName : homeName;
  const leftScore = m.home ? m.teamScore : m.opponentScore;
  const rightScore = m.home ? m.opponentScore : m.teamScore;
  const extra = m.finalDetail ? ` ${m.finalDetail}` : "";
  return `${left} ${String(leftScore)}-${String(rightScore)} ${right}${extra} (${shortDate(m.date)})`;
}

export function buildScheduleResearch(input: ScheduleResearchInput): ScheduleResearch {
  const side: ResearchSide =
    input.outcomeIndex === 2 ? "draw" : input.outcomeIndex === 1 ? "away" : "home";
  const homeName = input.home.name;
  const awayName = input.away.name;
  const team = side === "draw" ? "Draw" : side === "home" ? homeName : awayName;
  const opponent =
    side === "draw" ? `${homeName} v ${awayName}` : side === "home" ? awayName : homeName;

  const line = input.line;
  const bookBps =
    line === null
      ? null
      : side === "home"
        ? line.homeBps
        : side === "draw"
          ? line.drawBps
          : 10_000 - line.homeBps - (line.drawBps ?? 0);
  const book =
    line === null || bookBps === null ? null : { probabilityBps: bookBps, name: line.book };

  const facts: string[] = [];
  const f = input.facts;
  if (f) {
    if (f.neutralSite) facts.push(`Played at a neutral site${f.venue ? `: ${f.venue}` : ""}.`);
    else if (f.venue) facts.push(`${homeName} are at home, at ${f.venue}.`);
    // The side analysed first; the Draw reads both sides, home first.
    const order: ("home" | "away")[] = side === "away" ? ["away", "home"] : ["home", "away"];
    for (const s of order) {
      facts.push(...sideFacts(s === "home" ? homeName : awayName, f[s], input.threeWay));
    }
    if (f.meetings.length > 0) {
      const draws = f.meetings.filter((m) => m.outcome === "D").length;
      const list = f.meetings.map((m) => meetingText(m, homeName, awayName)).join("; ");
      const drawNote =
        input.threeWay && side === "draw"
          ? ` ${String(draws)} of the ${String(f.meetings.length)} ended level.`
          : "";
      facts.push(`Their last stored meetings: ${list}.${drawNote}`);
    }
  }

  const live =
    input.status === "in_progress" && input.homeScore !== null && input.awayScore !== null
      ? { homeScore: input.homeScore, awayScore: input.awayScore }
      : null;

  const note =
    `No Mantua model covers the ${input.leagueName}, so there is no Mantua probability here. ` +
    "The price is the market's and the line is the sportsbook's; the rest is what the stored games show.";
  const tradeArgs = `mantua_simulate_trade with providerEventId ${input.providerEventId} and outcomeIndex ${String(input.outcomeIndex)}`;
  const next = input.market
    ? `Relay the market price, the sportsbook line and the facts${input.weather ? ", and the weather in one short sentence quoting only its figures" : ""}. Form no probability of your own and call no side value. To trade this side: ${tradeArgs}.`
    : "There is no market for this side yet: relay the facts and say no market is open. Form no probability of your own.";

  return {
    status: "ok",
    kind: "schedule",
    league: input.league,
    providerEventId: input.providerEventId,
    outcomeIndex: input.outcomeIndex,
    side,
    team,
    opponent,
    market: input.market,
    book,
    live,
    facts,
    weather: input.weather
      ? {
          status: input.weather.status,
          text: input.weather.text,
          flags: input.weather.flags,
          material: input.weather.material,
          source: input.weather.source,
          note: input.weather.note,
        }
      : null,
    note,
    next,
  };
}
