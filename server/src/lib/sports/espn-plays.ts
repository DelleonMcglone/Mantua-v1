/**
 * ESPN game summary → plays.
 *
 * On a trial Sportradar key the live tick reads ESPN only (R-012), and until
 * 2026-12-03 ESPN had no play-by-play here: a live game carried a score and
 * nothing else, so the agent could not describe a quarter. The summary
 * endpoint (`/summary?event=<id>`, the one `getEvent` already reads) carries
 * the whole play log under `drives`.
 *
 * Shape (read from a live payload, 2026-12-03): `drives.previous[]` and
 * `drives.current`, each a drive `{id, team, plays[]}`; a play is
 * `{sequenceNumber, type.text, text, period.number, clock.displayValue,
 * homeScore, awayScore, scoringPlay, wallclock, statYardage, start, end}`
 * where `start`/`end` are `{down, distance, yardsToEndzone, possessionText,
 * team.id}`. The drive in progress appears in BOTH `previous` and `current`;
 * the planner collapses a repeated sequence, so that is harmless.
 *
 * Same rule as every parser against this undocumented backend: fields are
 * read as `unknown`, a play without a numeric sequence is skipped, nothing
 * is guessed.
 */

import { type LeagueSlug, type ProviderPlay, ProviderShapeError, teamKey } from "./provider.ts";

/** `game_plays.play_type` is varchar(32); ESPN's longest labels run close. */
const PLAY_TYPE_MAX = 32;

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function asNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function asText(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

function asId(v: unknown): string | undefined {
  if (typeof v === "string" && v !== "") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

/** ESPN team id → provider-agnostic team key, from the summary's own header
 *  and drive objects (plays name teams by id only). */
function teamKeysById(root: Record<string, unknown>, league: LeagueSlug): Map<string, string> {
  const out = new Map<string, string>();
  const add = (teamRaw: unknown): void => {
    const team = asRecord(teamRaw);
    const id = asId(team?.["id"]);
    const abbreviation = asText(team?.["abbreviation"]);
    if (id && abbreviation) out.set(id, teamKey(league, abbreviation));
  };
  const competitions = asRecord(root["header"])?.["competitions"];
  const competition = Array.isArray(competitions) ? asRecord(competitions[0]) : null;
  const competitors = competition?.["competitors"];
  if (Array.isArray(competitors)) for (const c of competitors) add(asRecord(c)?.["team"]);
  return out;
}

/**
 * Parse a summary payload into plays, in the feed's order.
 * @param payload the `/summary?event=` response
 * @param league the league the game belongs to (namespaces the team keys)
 * @returns one entry per play with a numeric sequence; `[]` before kickoff
 * @throws ProviderShapeError when the payload is not a summary at all
 */
export function parseEspnPlays(payload: unknown, league: LeagueSlug): ProviderPlay[] {
  const root = asRecord(payload);
  if (!root || !asRecord(root["header"])) {
    throw new ProviderShapeError("payload is not a game summary");
  }
  // A game that has not kicked off has no `drives` block: no plays, not an error.
  const drives = asRecord(root["drives"]);
  if (!drives) return [];

  const teams = teamKeysById(root, league);
  const driveList: Record<string, unknown>[] = [];
  const previous = drives["previous"];
  if (Array.isArray(previous)) {
    for (const d of previous) {
      const rec = asRecord(d);
      if (rec) driveList.push(rec);
    }
  }
  const current = asRecord(drives["current"]);
  if (current) driveList.push(current);

  const out: ProviderPlay[] = [];
  for (const drive of driveList) {
    const driveId = asId(drive["id"]);
    const plays = drive["plays"];
    if (!Array.isArray(plays)) continue;
    for (const playRaw of plays) {
      const play = asRecord(playRaw);
      if (!play) continue;
      const sequence = asNumber(play["sequenceNumber"]);
      if (sequence === undefined) continue; // no cursor — skip, never guess

      const period = asNumber(asRecord(play["period"])?.["number"]);
      const clock = asText(asRecord(play["clock"])?.["displayValue"]);
      const playType = asText(asRecord(play["type"])?.["text"])?.slice(0, PLAY_TYPE_MAX);
      const description = asText(play["text"]);
      const homeScore = asNumber(play["homeScore"]);
      const awayScore = asNumber(play["awayScore"]);

      const start = asRecord(play["start"]);
      const end = asRecord(play["end"]);
      const startTeamId = asId(asRecord(start?.["team"])?.["id"]);
      const endTeamId = asId(asRecord(end?.["team"])?.["id"]);
      const startKey = startTeamId ? teams.get(startTeamId) : undefined;
      const endKey = endTeamId ? teams.get(endTeamId) : undefined;

      // Down and distance are 0 on plays that have none (kickoffs, timeouts).
      const down = asNumber(start?.["down"]);
      const distance = asNumber(start?.["distance"]);
      const hasDown = down !== undefined && down >= 1 && down <= 4;
      const yardsToEndzone = asNumber(start?.["yardsToEndzone"]);
      const fieldPosition = asText(start?.["possessionText"]);
      const yards = asNumber(play["statYardage"]);
      const wallClock = asText(play["wallclock"]);

      const detail: Record<string, unknown> = {
        ...(endKey ? { possessionAfter: endKey } : {}),
        ...(wallClock ? { wallClock } : {}),
        ...(driveId ? { driveId } : {}),
        ...(hasDown ? { down } : {}),
        ...(hasDown && distance !== undefined ? { distance } : {}),
        ...(hasDown && yardsToEndzone !== undefined ? { yardsToEndzone } : {}),
        ...(hasDown && fieldPosition ? { fieldPosition } : {}),
        ...(yards !== undefined ? { yards } : {}),
        ...(play["isPenalty"] === true ? { penalty: true } : {}),
        ...(play["isTurnover"] === true ? { turnover: true } : {}),
      };

      out.push({
        sequence,
        ...(period !== undefined ? { period } : {}),
        ...(clock ? { clock } : {}),
        ...(playType ? { playType } : {}),
        ...(description ? { description } : {}),
        ...(startKey ? { teamKey: startKey } : {}),
        scoringPlay: play["scoringPlay"] === true,
        ...(homeScore !== undefined ? { homeScore } : {}),
        ...(awayScore !== undefined ? { awayScore } : {}),
        ...(Object.keys(detail).length > 0 ? { detail } : {}),
      });
    }
  }
  return out;
}

/** Both teams' box-score lines: ESPN stat name → display value. */
export interface EspnTeamTotals {
  home: Record<string, string>;
  away: Record<string, string>;
}

/** A box score has a few dozen short lines per team; anything past these
 *  bounds is not a box score and is not stored. */
const TOTALS_MAX_STATS = 60;
const TOTALS_MAX_LENGTH = 32;

/**
 * The summary's team box score (`boxscore.teams[]`, each `{homeAway,
 * statistics: [{name, displayValue}]}`): first downs, total yards, time of
 * possession and the rest, as ESPN displays them. Game totals to date.
 * @param payload the `/summary?event=` response
 * @returns both sides' lines, or null when the payload has no line for
 *   either team (before kickoff the block is absent or empty)
 */
export function parseEspnTeamTotals(payload: unknown): EspnTeamTotals | null {
  const teams = asRecord(asRecord(payload)?.["boxscore"])?.["teams"];
  if (!Array.isArray(teams)) return null;
  const out: EspnTeamTotals = { home: {}, away: {} };
  for (const teamRaw of teams) {
    const team = asRecord(teamRaw);
    const side = team?.["homeAway"];
    if (side !== "home" && side !== "away") continue;
    const statistics = team?.["statistics"];
    if (!Array.isArray(statistics)) continue;
    for (const statRaw of statistics.slice(0, TOTALS_MAX_STATS)) {
      const stat = asRecord(statRaw);
      const name = asText(stat?.["name"]);
      const value = asText(stat?.["displayValue"]);
      if (!name || !value) continue;
      if (name.length > TOTALS_MAX_LENGTH || value.length > TOTALS_MAX_LENGTH) continue;
      out[side][name] = value;
    }
  }
  if (Object.keys(out.home).length === 0 && Object.keys(out.away).length === 0) return null;
  return out;
}
