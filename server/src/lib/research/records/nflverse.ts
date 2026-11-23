/**
 * Task 030 — the official injury report (nflverse mirror, official tier)
 * to source records, one per player with a game status (Out, Doubtful,
 * Questionable). A row's publication time is its filing time when the
 * file has one, else Task 004's official final-report time for the
 * team's game that week. GSIS ids are linked already.
 */

import { readCsv, str } from "../../adjust/csv.ts";
import { officialReportAsOf } from "../../adjust/injuries.ts";
import { teamCode } from "../../adjust/teams.ts";
import type { CanonicalGame } from "../../odds/schedule.ts";
import { sanitize } from "../excerpt.ts";
import type { SourceRecord } from "../types.ts";

const STATUSES = ["Out", "Doubtful", "Questionable"];

/**
 * @param csv an nflverse `injuries_{season}.csv`
 * @param games the canonical schedule, for each row's kickoff
 * @param retrievedMs when the file was read
 */
export function nflverseInjuryRecords(
  csv: string,
  games: readonly CanonicalGame[],
  retrievedMs: number,
): SourceRecord[] {
  const out: SourceRecord[] = [];
  for (const r of readCsv(csv)) {
    const status = r["report_status"] ?? "";
    const id = str(r["gsis_id"]);
    const name = str(r["full_name"]);
    const rawTeam = str(r["team"]);
    if (!STATUSES.includes(status) || !id || !name || !rawTeam || r["game_type"] === "PRE")
      continue;
    const team = teamCode(rawTeam);
    const season = Number(r["season"]);
    const week = Number(r["week"]);
    const game = games.find(
      (g) =>
        g.season === season &&
        g.week === week &&
        (g.homeTeamKey === `nfl:${team}` || g.awayTeamKey === `nfl:${team}`),
    );
    const filed = Date.parse(r["date_modified"] ?? "");
    const published = Number.isFinite(filed)
      ? filed
      : game
        ? officialReportAsOf(game.kickoffMs)
        : null;
    if (published === null) continue;
    const pos = (r["position"] ?? "").toUpperCase();
    const injury = str(r["report_primary_injury"]);
    const practice = str(r["practice_status"]);
    out.push({
      id: `nflverse_injuries:${String(season)}:${String(week)}:${id}`,
      sourceId: "nflverse_injuries",
      feed: "injury_reports",
      url: null,
      outlet: "NFL injury report (nflverse mirror)",
      tier: "official",
      publishedMs: published,
      retrievedMs,
      revision: `${status}|${practice ?? ""}`,
      text: sanitize(
        `${name} (${pos}, ${team}) final injury report, week ${String(week)}: ${status}${injury ? ` (${injury})` : ""}.${practice ? ` Practice: ${practice}.` : ""}`,
      ),
      status,
      hints: {
        espnAthleteIds: [],
        sportradarPlayerIds: [],
        gsisIds: [id],
        teams: [team],
        names: [sanitize(name)],
        positions: { [sanitize(name)]: pos },
      },
      paywalled: false,
    });
  }
  return out;
}
