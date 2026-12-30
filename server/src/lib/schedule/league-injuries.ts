/**
 * Open injury reports for a schedule league, read from ESPN's free site API
 * when the chat asks (founder, 2026-12-30: use the free ESPN data).
 *
 * This read stores nothing (a chat keeps its own results, as for every read): one call returns a league's whole report, kept in
 * memory for a few minutes. Only leagues whose report ESPN fills are
 * offered; soccer and college basketball come back empty there, and college
 * football lists a handful of players, which would read as "nobody else is
 * hurt".
 *
 * The answer has the shape of the NFL's `get_player_injury_status` for a
 * team, so the page draws it with the same card. ESPN's written comments
 * are left out: they are its editorial text, and free text for the model.
 */
import { ResilientJson } from "../sports/resilience.ts";
import { registryLeague, type RegistryLeague, type ScheduleLeagueId } from "./registry.ts";

/** The leagues whose injury report ESPN publishes in full. */
export const INJURY_LEAGUES: readonly ScheduleLeagueId[] = ["nba", "wnba", "mlb", "nhl"];

export const LEAGUE_INJURIES_MAX_ROWS = 40;
const TTL_MS = 10 * 60_000;
const ESPN_HOSTS = ["https://site.api.espn.com", "https://site.web.api.espn.com"] as const;

export const LEAGUE_INJURIES_NOTE =
  "Open injury reports as ESPN lists them now. Facts only: a player who is not listed is not confirmed healthy, and a status is the team's report, not a forecast of who plays.";

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** A short single-line string, or nothing: a feed's words never run long. */
const str = (v: unknown, max = 60): string | undefined => {
  if (typeof v !== "string") return undefined;
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return s === "" ? undefined : s.slice(0, max);
};

/** The feed's status names, as the NFL read spells them. */
const STATUS: Readonly<Record<string, string>> = {
  INJURY_STATUS_OUT: "out",
  INJURY_STATUS_DOUBTFUL: "doubtful",
  INJURY_STATUS_QUESTIONABLE: "questionable",
  INJURY_STATUS_PROBABLE: "probable",
  INJURY_STATUS_DAYTODAY: "day_to_day",
  INJURY_STATUS_IR: "ir",
  INJURY_STATUS_INJURY_RESERVE: "ir",
  INJURY_STATUS_SUSPENSION: "suspended",
};

export interface LeagueInjury {
  player: string;
  position: string | null;
  /** out, doubtful, questionable, probable, day_to_day, ir, suspended; or the feed's own word. */
  status: string;
  /** "Foot, Fracture, Left": the feed's own short fields. */
  description: string | null;
  /** When the feed last updated this report, ISO 8601. */
  providerUpdatedAt: string | null;
  /** YYYY-MM-DD the feed expects the player back, when it gives one. */
  expectedReturn: string | null;
}

export interface LeagueInjuryTeam {
  name: string;
  abbreviation: string | null;
  injuries: LeagueInjury[];
}

/** Every field is read as unknown; a row without a name or a status is dropped. */
export function parseLeagueInjuries(payload: unknown): LeagueInjuryTeam[] {
  const out: LeagueInjuryTeam[] = [];
  for (const teamRaw of arr(rec(payload)?.["injuries"])) {
    const team = rec(teamRaw);
    const name = str(team?.["displayName"]);
    if (!team || !name) continue;
    let abbreviation: string | null = null;
    const injuries: LeagueInjury[] = [];
    for (const raw of arr(team["injuries"])) {
      const item = rec(raw);
      const athlete = rec(item?.["athlete"]);
      const player = str(athlete?.["displayName"]);
      const type = rec(item?.["type"]);
      const status = STATUS[str(type?.["name"]) ?? ""] ?? str(item?.["status"], 24)?.toLowerCase();
      if (!item || !athlete || !player || !status) continue;
      abbreviation ??= str(rec(athlete["team"])?.["abbreviation"], 8) ?? null;
      const details = rec(item["details"]);
      const what = [str(details?.["type"]), str(details?.["detail"]), str(details?.["side"])]
        .filter((s) => s !== undefined && !/^not specified$/i.test(s))
        .join(", ");
      const at = Date.parse(str(item["date"]) ?? "");
      const back = str(details?.["returnDate"]);
      injuries.push({
        player,
        position: str(rec(athlete["position"])?.["abbreviation"], 8) ?? null,
        status,
        description: what === "" ? null : what,
        providerUpdatedAt: Number.isFinite(at) ? new Date(at).toISOString() : null,
        expectedReturn: back !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(back) ? back : null,
      });
    }
    out.push({ name, abbreviation, injuries });
  }
  return out;
}

const norm = (s: string | null | undefined): string =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** A name as whole words: "St. Louis Blues" is st, louis, blues. */
const words = (s: string): string[] =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w !== "");

/** The last words that two teams of one league share (Boston Red Sox, Chicago White Sox). */
const SHARED_LAST_WORDS: ReadonlySet<string> = new Set(["sox"]);

const startsAt = (hay: readonly string[], needle: readonly string[], at: number): boolean =>
  needle.every((w, k) => hay[at + k] === w);

/**
 * "celtics", "Boston" and "BOS" all find Boston. An exact abbreviation or
 * name wins; then the asked words found together in the name; then a longer
 * name that ends with the feed's ("Los Angeles Clippers" for "LA Clippers",
 * "Oakland Athletics" for "Athletics"), the longest ending winning. Whole
 * words only: "Hornets" is never the Nets, and "Red Sox" never the Reds.
 */
export function injuryTeamsMatching(
  teams: readonly LeagueInjuryTeam[],
  query: string,
): LeagueInjuryTeam[] {
  const q = norm(query);
  if (q === "") return [];
  const exact = teams.filter((t) => norm(t.abbreviation) === q || norm(t.name) === q);
  if (exact.length > 0) return exact;
  const asked = words(query);
  const part = teams.filter((t) => {
    const name = words(t.name);
    return name.some((_, at) => startsAt(name, asked, at));
  });
  if (part.length > 0) return part;
  /** How many of the name's last words the asked name ends with. */
  const ending = (t: LeagueInjuryTeam): number => {
    const name = words(t.name);
    for (let from = 0; from < name.length; from++) {
      const tail = name.slice(from);
      // A last word two teams share is not a name by itself: "Red Sox" is not the White Sox.
      if (tail.length === 1 && name.length > 1 && SHARED_LAST_WORDS.has(tail[0] ?? "")) continue;
      if (tail.length <= asked.length && startsAt(asked, tail, asked.length - tail.length))
        return tail.length;
    }
    return 0;
  };
  const scored = teams.map((t) => ({ t, score: ending(t) }));
  const best = Math.max(0, ...scored.map((x) => x.score));
  return best === 0 ? [] : scored.filter((x) => x.score === best).map((x) => x.t);
}

export type LeagueInjuriesFetch = (league: RegistryLeague) => Promise<unknown>;

const http = new ResilientJson(ESPN_HOSTS);
const fromEspn: LeagueInjuriesFetch = async (league) =>
  (
    await http.get<unknown>(
      `espn:league-injuries:${league.leagueId}`,
      `/apis/site/v2/sports/${league.providerKey}/injuries`,
      TTL_MS,
    )
  ).value;

export interface ChatLeagueInjuries {
  league: string;
  team: { name: string; league: string };
  openInjuries: LeagueInjury[];
  truncated: boolean;
  note: string;
}

/**
 * The tool: one team's open injury reports in a league other than the NFL.
 * A team with no report is in the feed's list of teams or it is not: an
 * unlisted team has no open report, which is said, never read as "healthy".
 */
export async function readLeagueInjuriesForChat(
  input: Record<string, unknown>,
  fetchReport: LeagueInjuriesFetch = fromEspn,
): Promise<ChatLeagueInjuries | { error: string; leagues?: readonly string[]; teams?: string[] }> {
  const id = input["league"];
  const league =
    typeof id === "string" && (INJURY_LEAGUES as readonly string[]).includes(id)
      ? registryLeague(id)
      : undefined;
  if (!league) {
    return {
      error:
        id === "nfl"
          ? "The NFL has its own tool: use get_player_injury_status."
          : "Injury reports are not available for this league. They are available for the listed leagues only.",
      leagues: INJURY_LEAGUES,
    };
  }
  const asked = typeof input["team"] === "string" ? input["team"].trim() : "";
  if (asked === "") return { error: "Pass team: a city, nickname or abbreviation." };
  const teams = parseLeagueInjuries(await fetchReport(league));
  if (teams.length === 0) {
    return {
      error: `${league.displayName} has no injury report right now. This does not mean that nobody is hurt.`,
    };
  }
  const hits = injuryTeamsMatching(teams, asked);
  if (hits.length !== 1) {
    return {
      error:
        hits.length === 0
          ? `That name was not found in the ${league.displayName} injury report. Either the report spells the team differently, or the team has no open report.`
          : `More than one team matches that name: ${hits
              .slice(0, 6)
              .map((t) => t.name)
              .join(", ")}.`,
      teams: (hits.length === 0 ? teams : hits).map((t) => t.name),
    };
  }
  const team = hits[0];
  return {
    league: league.leagueId,
    team: { name: team.name, league: league.displayName },
    openInjuries: team.injuries.slice(0, LEAGUE_INJURIES_MAX_ROWS),
    truncated: team.injuries.length > LEAGUE_INJURIES_MAX_ROWS,
    note: LEAGUE_INJURIES_NOTE,
  };
}
