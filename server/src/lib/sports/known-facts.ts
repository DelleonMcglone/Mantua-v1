/**
 * Facts the analysis used to call unknown although Mantua can read them
 * (owner, 2026-11-29): who starts at quarterback, the two teams' history,
 * and how the sportsbook line has moved, including since each injury was
 * reported. Pure: the callers supply the rows.
 *
 * Context only. Nothing here reaches the estimator or changes a
 * probability; the estimator keeps its own inputs (roster-rules.ts).
 */

import { H2H_FROM_SEASON, H2H_PAIRS, H2H_THROUGH_SEASON } from "./h2h-data.ts";

const EASTERN_DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
});
const EASTERN_DAY_YEAR = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
});

export const nickname = (team: string): string => team.trim().split(/\s+/).at(-1) ?? team.trim();
const signed = (p: number): string => `${p > 0 ? "+" : p < 0 ? "-" : ""}${Math.abs(p).toFixed(1)}`;
const pct = (bps: number): string => `${(bps / 100).toFixed(1)}%`;
const plural = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

// ─── Head-to-head ───────────────────────────────────────────────────────────

/** Franchises whose history in the file includes seasons under another name. */
const FORMER_NAMES: Readonly<Partial<Record<string, { name: string; through: number }>>> = {
  LV: { name: "Oakland Raiders", through: 2019 },
  LAC: { name: "San Diego Chargers", through: 2016 },
  LA: { name: "St. Louis Rams", through: 2015 },
};

/** Meetings after this instant come from Mantua's own events, not the file. */
export const H2H_LIVE_FROM_MS = Date.UTC(H2H_THROUGH_SEASON + 1, 2, 1);

export interface HistoryTeam {
  /** Canonical code (LV, LAC, LA, JAC, WAS…), or null when it is not an NFL franchise key. */
  code: string | null;
  name: string;
}

/** A finished meeting from Mantua's events, for the season the file does not cover. */
export interface LiveMeeting {
  startsAt: Date;
  /** True when `team` (the first argument of headToHeadHistory) was at home. */
  teamAtHome: boolean;
  teamScore: number;
  opponentScore: number;
  /** True for a postseason game. Preseason games are never passed in (game-snapshot.ts). */
  playoff?: boolean;
}

export interface PastMeeting {
  /** yyyy-mm-dd */
  day: string;
  teamAtHome: boolean;
  teamScore: number;
  opponentScore: number;
  playoff: boolean;
}

export interface HeadToHeadHistory {
  fromSeason: number;
  meetings: number;
  teamWins: number;
  opponentWins: number;
  ties: number;
  /** Newest first, at most five. */
  last: PastMeeting[];
  text: string;
}

export const teamCodeOfKey = (key: string | null | undefined): string | null => {
  const m = /^nfl:([A-Z]{2,3})$/.exec(key ?? "");
  return m?.[1] ?? null;
};

function fileMeetings(
  team: string,
  opponent: string,
): {
  teamWins: number;
  opponentWins: number;
  ties: number;
  last: PastMeeting[];
} | null {
  const teamFirst = team < opponent;
  const key = teamFirst ? `${team}|${opponent}` : `${opponent}|${team}`;
  if (!Object.hasOwn(H2H_PAIRS, key)) return null;
  const raw = H2H_PAIRS[key];
  const [record = "", games = ""] = raw.split("|");
  const [a = 0, b = 0, t = 0] = record.split(",").map(Number);
  const last = games
    .split(";")
    .filter(Boolean)
    .map((g): PastMeeting => {
      const [day = "", home = "", hs = "0", as = "0", flag] = g.split(",");
      const teamAtHome = home === team;
      return {
        day: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`,
        teamAtHome,
        teamScore: Number(teamAtHome ? hs : as),
        opponentScore: Number(teamAtHome ? as : hs),
        playoff: flag === "P",
      };
    });
  return { teamWins: teamFirst ? a : b, opponentWins: teamFirst ? b : a, ties: t, last };
}

function meetingText(m: PastMeeting, team: string, opponent: string): string {
  const when = EASTERN_DAY_YEAR.format(new Date(`${m.day}T17:00:00Z`));
  const [winner, loser, hi, lo] =
    m.teamScore >= m.opponentScore
      ? [team, opponent, m.teamScore, m.opponentScore]
      : [opponent, team, m.opponentScore, m.teamScore];
  const home = m.teamAtHome ? team : opponent;
  const result =
    hi === lo
      ? `${nickname(team)} and ${nickname(opponent)} tied ${String(hi)}-${String(lo)}`
      : `${nickname(winner)} ${String(hi)}-${String(lo)} over the ${nickname(loser)}`;
  return `${when}: ${result}, at the ${nickname(home)}${m.playoff ? " (playoffs)" : ""}`;
}

/**
 * Every meeting on record between two NFL franchises: the generated file
 * through its last season, then Mantua's own finals after it.
 *
 * @param team the side the analysis is for
 * @param opponent the other side
 * @param live finished meetings from Mantua's events (any date; earlier ones are dropped)
 * @returns the record, or null when either side is not an NFL franchise
 */
export function headToHeadHistory(
  team: HistoryTeam,
  opponent: HistoryTeam,
  live: readonly LiveMeeting[],
): HeadToHeadHistory | null {
  if (team.code === null || opponent.code === null || team.code === opponent.code) return null;
  const file = fileMeetings(team.code, opponent.code);
  if (file === null) return null;
  const recent = live
    .filter((m) => m.startsAt.getTime() >= H2H_LIVE_FROM_MS)
    .sort((x, y) => y.startsAt.getTime() - x.startsAt.getTime())
    .map(
      (m): PastMeeting => ({
        day: m.startsAt.toISOString().slice(0, 10),
        teamAtHome: m.teamAtHome,
        teamScore: m.teamScore,
        opponentScore: m.opponentScore,
        playoff: m.playoff === true,
      }),
    );
  let teamWins = file.teamWins;
  let opponentWins = file.opponentWins;
  let ties = file.ties;
  for (const m of recent) {
    if (m.teamScore > m.opponentScore) teamWins += 1;
    else if (m.teamScore < m.opponentScore) opponentWins += 1;
    else ties += 1;
  }
  const meetings = teamWins + opponentWins + ties;
  const last = [...recent, ...file.last].slice(0, 5);
  const former = [team.code, opponent.code]
    .map((c) => FORMER_NAMES[c])
    .filter((f): f is { name: string; through: number } => f !== undefined)
    .map((f) => `the ${f.name} (through ${String(f.through)})`);
  const record =
    meetings === 0
      ? `${team.name} and ${opponent.name} have not met since ${String(H2H_FROM_SEASON)}.`
      : `Since ${String(H2H_FROM_SEASON)}, playoffs included: ${team.name} ${String(teamWins)}, ${opponent.name} ${String(opponentWins)}${
          ties > 0 ? `, ${plural(ties, "tie", "ties")}` : ""
        } in ${plural(meetings, "meeting", "meetings")}.`;
  const lastText =
    last.length === 0
      ? ""
      : ` Most recent: ${last
          .slice(0, 3)
          .map((m) => meetingText(m, team.name, opponent.name))
          .join("; ")}.`;
  const formerText = former.length > 0 ? ` Counts games played as ${former.join(" and ")}.` : "";
  return {
    fromSeason: H2H_FROM_SEASON,
    meetings,
    teamWins,
    opponentWins,
    ties,
    last,
    text: `${record}${lastText}${formerText}`,
  };
}

// ─── Quarterbacks ───────────────────────────────────────────────────────────

export interface RosterQuarterback {
  name: string;
  /** Season passing volume from the provider's stats, null when it has none. */
  passingVolume: number | null;
}

export interface ListedInjury {
  player: string | null;
  position: string | null;
  status: string;
  reportedAt?: string | null;
  isStarter?: boolean | null;
}

export interface QuarterbackRead {
  starter: string | null;
  backup: string | null;
  /** The starter's open injury status, null when he is not on the report. */
  status: string | null;
  /** How the order was read. */
  source: "depth chart" | "season passing volume" | null;
  /** True when the starter is on the report, or could not be read. */
  doubt: boolean;
  text: string;
}

/** A player's name reduced for matching: lower case, no suffix, letters only. */
export const normName = (s: string): string =>
  s
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "")
    .replace(/[^a-z]/g, "");
const norm = normName;

/** Statuses that mean the player is not expected to play. */
const NOT_PLAYING = /\b(out|ir|injured reserve|doubtful|pup|suspen|nfi|reserve)/i;

/**
 * Who starts at quarterback for one team, and who is behind him.
 *
 * @param team the team's display name
 * @param depth quarterbacks in depth-chart order, first is the starter; null or empty when not read
 * @param roster the team's quarterbacks with their passing volume, the fallback order
 * @param injuries the team's open injury report
 */
export function quarterbackRead(
  team: string,
  depth: readonly string[] | null,
  roster: readonly RosterQuarterback[],
  injuries: readonly ListedInjury[],
): QuarterbackRead {
  const byVolume = [...roster]
    .filter((p) => p.passingVolume !== null && p.passingVolume > 0)
    .sort((a, b) => (b.passingVolume ?? 0) - (a.passingVolume ?? 0))
    .map((p) => p.name);
  const fromDepth = depth !== null && depth.length > 0;
  const order = fromDepth ? [...depth] : byVolume;
  const starter = order.at(0) ?? null;
  if (starter === null) {
    return {
      starter: null,
      backup: null,
      status: null,
      source: null,
      doubt: true,
      text: `${team}: the starting quarterback could not be read (no depth chart and no passing stats on the roster).`,
    };
  }
  const others = [...order.slice(1), ...roster.map((p) => p.name)].filter(
    (n) => norm(n) !== norm(starter),
  );
  const backup = others.at(0) ?? null;
  const listed = injuries.find((i) => i.player !== null && norm(i.player) === norm(starter));
  const status = listed?.status ?? null;
  const source: QuarterbackRead["source"] = fromDepth ? "depth chart" : "season passing volume";
  const how = fromDepth ? "first on the depth chart" : "the team's leading passer this season";
  const next = backup === null ? "" : ` Backup: ${backup}.`;
  if (status === null) {
    return {
      starter,
      backup,
      status,
      source,
      doubt: false,
      text: `${team}: ${starter} starts (${how}) and is not on the injury report.${next}`,
    };
  }
  const since = listed?.reportedAt
    ? ` since ${EASTERN_DAY.format(new Date(listed.reportedAt))}`
    : "";
  const consequence = NOT_PLAYING.test(status)
    ? backup === null
      ? " No backup could be read."
      : ` ${backup} is the expected starter.`
    : next;
  return {
    starter,
    backup,
    status,
    source,
    doubt: true,
    text: `${team}: ${starter} is ${how} and is listed ${status}${since}.${consequence}`,
  };
}

// ─── The sportsbook line over time ──────────────────────────────────────────

export interface LineObservation {
  observedAt: Date;
  homeImpliedBps: number;
  sportsbook: string | null;
  rawHomeOdds: string | null;
  rawAwayOdds: string | null;
  spread: string | null;
}

export interface TeamInjuries {
  team: string;
  /** True when this is the home team. */
  home: boolean;
  injuries: readonly ListedInjury[];
}

/** Which team a price move favoured. Computed from the numbers, never written by hand. */
export interface MovementDirection {
  /** The side whose probability rose; null when the price did not move. */
  toward: "home" | "away" | null;
  /** That side's name as passed in; null when the price did not move. */
  team: string | null;
  /** Size of the move in points, never negative. */
  points: number;
  /** "moved toward <team>" or "has not moved". */
  label: string;
}

/**
 * The direction of a move in a two-way price. A team's implied probability
 * going down is a move toward the other team: 72.0% to 69.7% for the home
 * team is a move toward the away team.
 *
 * @param firstHomeBps the home team's probability at the start, in bps
 * @param latestHomeBps the home team's probability now, in bps
 * @param names the two teams as they should be named in the label
 */
export function movementDirection(
  firstHomeBps: number,
  latestHomeBps: number,
  names: { home: string; away: string },
): MovementDirection {
  const move = Math.round((latestHomeBps - firstHomeBps) / 10) / 10;
  if (move === 0) return { toward: null, team: null, points: 0, label: "has not moved" };
  const toward = move > 0 ? "home" : "away";
  const team = toward === "home" ? names.home : names.away;
  return { toward, team, points: Math.abs(move), label: `moved toward ${team}` };
}

export interface LineHistory {
  /** Which team the line has moved toward since it was first recorded. */
  direction: MovementDirection;
  observations: number;
  firstAt: string;
  latestAt: string;
  /** The analysed side's vig-removed probability, first and latest, bps. */
  firstBps: number;
  latestBps: number;
  /** latest minus first for the analysed side, in points. */
  movePoints: number;
  sportsbook: string | null;
  moneyline: string | null;
  spread: string | null;
  text: string;
  /** One sentence per injury reported while the line was on record. */
  sinceReports: string[];
  /** Listed injuries reported before the first recorded line. */
  reportedBeforeFirst: number;
}

/** Most reports the reaction read lists; quarterbacks and starters first, then the newest. */
export const MAX_REPORTS = 4;

const american = (raw: string): string => (/^[+-]/.test(raw) ? raw : `+${raw}`);

/**
 * How the sportsbook line has moved while Mantua recorded it, and what it
 * has done since each injury was reported. A move after a report is not
 * proof the report caused it: other news lands in the same window.
 *
 * @param observations every recorded line for the game, any order
 * @param side the analysed side
 * @param names display names of the two teams
 * @param reports both teams' open injury reports
 * @param nowMs observations after this instant are ignored
 * @returns null when no line was recorded
 */
export function lineHistory(
  observations: readonly LineObservation[],
  side: "home" | "away",
  names: { home: string; away: string },
  reports: readonly TeamInjuries[],
  nowMs: number,
): LineHistory | null {
  const obs = observations
    .filter((o) => o.observedAt.getTime() <= nowMs)
    .sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime());
  const first = obs.at(0);
  const latest = obs.at(-1);
  if (!first || !latest) return null;
  const forSide = (homeBps: number, s: "home" | "away"): number =>
    s === "home" ? homeBps : 10_000 - homeBps;
  const firstBps = forSide(first.homeImpliedBps, side);
  const latestBps = forSide(latest.homeImpliedBps, side);
  const movePoints = Math.round((latestBps - firstBps) / 10) / 10;
  const direction = movementDirection(first.homeImpliedBps, latest.homeImpliedBps, names);
  const team = side === "home" ? names.home : names.away;
  const book = latest.sportsbook ?? first.sportsbook;
  const via = book ? ` (${book}, via ESPN)` : "";
  const firstDay = EASTERN_DAY.format(first.observedAt);
  const text =
    obs.length === 1 || movePoints === 0
      ? `Sportsbook line${via}: ${team} ${pct(latestBps)}, ${
          obs.length === 1 ? "first recorded" : "unchanged since it was first recorded"
        } ${firstDay}.`
      : `Sportsbook line${via}: ${team} ${pct(firstBps)} when first recorded ${firstDay}, ${pct(latestBps)} now, ${signed(movePoints)} pts across ${plural(obs.length, "recorded line", "recorded lines")}. The line has ${direction.label}.`;

  const moneyline =
    latest.rawHomeOdds !== null && latest.rawAwayOdds !== null
      ? `${names.home} ${american(latest.rawHomeOdds)}, ${names.away} ${american(latest.rawAwayOdds)}${book ? ` (${book})` : ""}`
      : null;
  const spreadNum = latest.spread === null ? NaN : Number(latest.spread);
  const spread = Number.isFinite(spreadNum)
    ? `${names.home} ${spreadNum > 0 ? "+" : ""}${spreadNum === 0 ? "pick" : String(spreadNum)}${book ? ` (${book})` : ""}`
    : null;

  const firstMs = first.observedAt.getTime();
  const all = reports.flatMap((r) =>
    r.injuries
      .filter((i) => typeof i.reportedAt === "string")
      .map((i) => ({ ...i, team: r.team, home: r.home, at: Date.parse(i.reportedAt ?? "") })),
  );
  const dated = all.filter((i) => Number.isFinite(i.at));
  const reportedBeforeFirst = dated.filter((i) => i.at <= firstMs).length;
  const rank = (i: { position: string | null; isStarter?: boolean | null }): number =>
    (i.position ?? "").toUpperCase() === "QB" ? 0 : i.isStarter === true ? 1 : 2;
  const during = dated
    .filter((i) => i.at > firstMs && i.at <= latest.observedAt.getTime())
    .sort((a, b) => rank(a) - rank(b) || b.at - a.at)
    .slice(0, MAX_REPORTS);
  const sinceReports = during.map((i) => {
    const base = obs.filter((o) => o.observedAt.getTime() <= i.at).at(-1) ?? first;
    const s = i.home ? "home" : "away";
    const move =
      Math.round((forSide(latest.homeImpliedBps, s) - forSide(base.homeImpliedBps, s)) / 10) / 10;
    const who = `${i.player ?? "A player"}${i.position ? ` (${i.position}, ${nickname(i.team)})` : ` (${nickname(i.team)})`}`;
    const day = EASTERN_DAY.format(new Date(i.at));
    const since = movementDirection(base.homeImpliedBps, latest.homeImpliedBps, {
      home: `the ${nickname(names.home)}`,
      away: `the ${nickname(names.away)}`,
    });
    return move === 0
      ? `${who} was listed ${i.status} on ${day}: the line has not moved since.`
      : `${who} was listed ${i.status} on ${day}: the line has moved ${signed(move)} pts for the ${nickname(i.team)} since (toward ${since.team ?? ""}).`;
  });

  return {
    direction,
    observations: obs.length,
    firstAt: first.observedAt.toISOString(),
    latestAt: latest.observedAt.toISOString(),
    firstBps,
    latestBps,
    movePoints,
    sportsbook: book,
    moneyline,
    spread,
    text,
    sinceReports,
    reportedBeforeFirst,
  };
}

/**
 * The "what has the market priced" sentence for the brief.
 *
 * @returns null when no line was recorded
 */
export function pricedInText(h: LineHistory | null): string | null {
  if (h === null) return null;
  const before =
    h.reportedBeforeFirst > 0
      ? `${plural(h.reportedBeforeFirst, "listed injury was", "listed injuries were")} reported before the line was first recorded, so the first number already had ${h.reportedBeforeFirst === 1 ? "it" : "them"}.`
      : "";
  if (h.sinceReports.length === 0) {
    return before === ""
      ? "No listed injury carries a report date inside the recorded line history."
      : `${before} None was reported after it.`;
  }
  return `${h.sinceReports.join(" ")}${before === "" ? "" : ` ${before}`} A move after a report is not proof the report caused it.`;
}
