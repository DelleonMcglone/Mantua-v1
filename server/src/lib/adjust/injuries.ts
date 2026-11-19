/**
 * Task 004 (WS3, WS4) — official injury reports with an as_of.
 *
 * nflverse publishes one row per player per game week: the final report
 * status (Out / Doubtful / Questionable), the position, and, through
 * 2024, `date_modified`, the time the row was filed (a median 47–55 h
 * before kickoff). 2025 has no timestamp, so its rows get the official
 * final-report time: 5 pm ET two days before a Saturday, Sunday or Monday
 * game, one day before a Wednesday, Thursday or Friday game. Measured on
 * 2022–2024, that rule would call 0.61% of rows available at kickoff −
 * 24 h that were really filed later (docs/tasks/004). A row is usable at a
 * decision time only when its as_of is at or before it. Pure.
 */

import { easternToUtcMs } from "../forecast/nflverse.ts";
import { readCsv, str } from "./csv.ts";
import { teamCode } from "./teams.ts";

export type ReportStatus = "Out" | "Doubtful" | "Questionable";

export interface InjuryRow {
  season: number;
  week: number;
  team: string;
  playerId: string;
  position: string;
  status: ReportStatus;
  /** Filing time, unix ms; null when the source has none (2025). */
  filedMs: number | null;
}

const STATUSES: readonly string[] = ["Out", "Doubtful", "Questionable"];

/** Rows with a status that can keep a player out; "Probable", "Note" and blanks are dropped. */
export function parseInjuries(csv: string): InjuryRow[] {
  const out: InjuryRow[] = [];
  for (const r of readCsv(csv)) {
    const status = r["report_status"] ?? "";
    const id = str(r["gsis_id"]);
    const team = str(r["team"]);
    if (!STATUSES.includes(status) || !id || !team || r["game_type"] === "PRE") continue;
    const t = Date.parse(r["date_modified"] ?? "");
    out.push({
      season: Number(r["season"]),
      week: Number(r["week"]),
      team: teamCode(team),
      playerId: id,
      position: (r["position"] ?? "").toUpperCase(),
      status: status as ReportStatus,
      filedMs: Number.isFinite(t) ? t : null,
    });
  }
  return out;
}

const ET_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The official final-report time for a kickoff: 5 pm ET, one or two days before. */
export function officialReportAsOf(kickoffMs: number): number {
  const part = (ms: number, t: string) =>
    ET_PARTS.formatToParts(new Date(ms)).find((p) => p.type === t)?.value ?? "";
  const back = ["Wed", "Thu", "Fri"].includes(part(kickoffMs, "weekday")) ? 1 : 2;
  const day = kickoffMs - back * 86_400_000;
  return easternToUtcMs(`${part(day, "year")}-${part(day, "month")}-${part(day, "day")}`, "17:00");
}

/** When a row became public: its filing time, else the official rule. */
export const rowAsOf = (row: InjuryRow, kickoffMs: number): number =>
  row.filedMs ?? officialReportAsOf(kickoffMs);

/** The rows a forecast at `asOfMs` may read. */
export function rowsKnownAt(
  rows: readonly InjuryRow[],
  kickoffMs: number,
  asOfMs: number,
): InjuryRow[] {
  return rows.filter((r) => rowAsOf(r, kickoffMs) <= asOfMs);
}
