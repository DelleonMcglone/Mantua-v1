/**
 * A read-only check of what the schedule pages serve (P44).
 *
 * Works on the public answers of `/api/sports/leagues`, `/slate` and
 * `/standings`, so it needs no secret and no database, and it can be run
 * against production from anywhere. It only reports: nothing here writes.
 */

/** A league as `/api/sports/leagues` gives it; only what the audit reads. */
export interface AuditLeague {
  leagueId: string;
  seasonStatus: string;
  nextGameAt: string | null;
  lastUpdated: string | null;
  /** When the season's last game is due; the status is worked out from it. */
  seasonEndDate?: string | null;
  /** The opening the page shows for a league between seasons. */
  nextSeasonStartDate?: string | null;
}

/** A date the answer may carry, as a time; NaN when absent or unreadable. */
function when(date: string | null | undefined): number {
  return typeof date === "string" ? Date.parse(date) : Number.NaN;
}

/** A game as `/api/sports/slate` gives it; only what the audit reads. */
export interface AuditGame {
  providerEventId: string;
  /** Epoch seconds. */
  startsAt: number;
  status: string;
  home: { name: string; rank?: unknown };
  away: { name: string; rank?: unknown };
  homeScore?: number | null;
  awayScore?: number | null;
  /** The TV listing; the page drops it once a game is over. */
  broadcast?: unknown;
  /** The "time changed" note; only a game still to be played has one. */
  scheduleChange?: unknown;
  /** Where a game being played stands (P65); only a game in play has one. */
  liveDetail?: unknown;
  /** How a finished game ended (P69); only a final game has one. */
  finalDetail?: unknown;
  /** A penalty shootout's score (P80); only a final game has one. */
  homeShootout?: unknown;
  awayShootout?: unknown;
}

/** A ranking the page would draw: absent, or a whole number from 1 to 25. */
function rankOk(rank: unknown): boolean {
  return (
    rank === undefined ||
    (typeof rank === "number" && Number.isInteger(rank) && rank >= 1 && rank <= 25)
  );
}

/** Standings as `/api/sports/standings` gives them, or null when none. */
export type AuditStandings = { groups: { name: string; rows: readonly unknown[] }[] } | null;

const HOUR_MS = 60 * 60 * 1000;
/** A league in season whose next game is this far in the past is not being read. */
export const AUDIT_NEXT_GAME_GRACE_MS = 6 * HOUR_MS;
/** The daily pass runs once a day; this allows one late run. */
export const AUDIT_UPDATE_MAX_AGE_MS = 30 * HOUR_MS;
/** A game that started this long ago is over, whatever the sport. */
export const AUDIT_GAME_MAX_MS = 8 * HOUR_MS;

/** How many games of one kind a finding names before it only counts. */
const NAMED = 3;

/**
 * The ending forms the page reads in plain words (client
 * `endingWords` in league-info.ts: "Final/OT", "Final/2OT", "Final/SO",
 * "Final/10", "AET", anything with "pen"). A finished game whose ending is
 * none of these still shows plain "Final", so the audit lists it: a new
 * form on the feed to teach the page. Keep the two in step.
 */
export function knownEnding(detail: string): boolean {
  const d = detail.trim();
  return (
    /^final\s*\/\s*\d*\s*ot$/i.test(d) ||
    /^final\s*\/\s*so$/i.test(d) ||
    /^final\s*\/\s*\d{2}$/i.test(d) ||
    /pen/i.test(d) ||
    /^(aet|final\s*\/\s*aet)$/i.test(d)
  );
}

function listed(kind: string, games: readonly AuditGame[]): string[] {
  if (games.length === 0) return [];
  const names = games
    .slice(0, NAMED)
    .map((g) => `${g.away.name} at ${g.home.name}`)
    .join("; ");
  return [`${String(games.length)} ${kind}: ${names}${games.length > NAMED ? "; ..." : ""}`];
}

/**
 * What looks wrong with one league, as plain sentences; empty when
 * nothing does. `games` is the league's slate for a window around now.
 */
export function auditLeague(
  league: AuditLeague,
  games: readonly AuditGame[],
  standings: AuditStandings,
  nowMs: number,
): string[] {
  const out: string[] = [];
  if (league.seasonStatus === "ACTIVE") {
    const next = league.nextGameAt === null ? Number.NaN : Date.parse(league.nextGameAt);
    if (Number.isNaN(next)) out.push("in season but no next game is known");
    else if (next < nowMs - AUDIT_NEXT_GAME_GRACE_MS) {
      out.push(`in season but its next game (${league.nextGameAt ?? ""}) is in the past`);
    }
  }
  // The season's own dates against its status (P63).
  const playing = league.seasonStatus === "ACTIVE" || league.seasonStatus === "POSTSEASON";
  if (playing && when(league.seasonEndDate) < nowMs - AUDIT_NEXT_GAME_GRACE_MS) {
    out.push(`in season but its season end (${league.seasonEndDate ?? ""}) has passed`);
  }
  if (!playing && when(league.nextSeasonStartDate) < nowMs - AUDIT_NEXT_GAME_GRACE_MS) {
    out.push(
      `between seasons but the opening it shows (${league.nextSeasonStartDate ?? ""}) has passed`,
    );
  }
  const updated = league.lastUpdated === null ? Number.NaN : Date.parse(league.lastUpdated);
  if (Number.isNaN(updated)) out.push("never updated");
  else if (updated < nowMs - AUDIT_UPDATE_MAX_AGE_MS) {
    out.push(`last updated ${league.lastUpdated ?? ""}, more than a day ago`);
  }

  const old = (g: AuditGame): boolean => g.startsAt * 1000 < nowMs - AUDIT_GAME_MAX_MS;
  out.push(
    ...listed(
      "past games still scheduled",
      games.filter((g) => g.status === "scheduled" && old(g)),
    ),
    ...listed(
      "games still in progress long after their start",
      games.filter((g) => g.status === "in_progress" && old(g)),
    ),
    ...listed(
      "finals without a score",
      games.filter(
        (g) =>
          g.status === "final" &&
          (typeof g.homeScore !== "number" || typeof g.awayScore !== "number"),
      ),
    ),
  );
  // The rules the page's own marks follow (P23, P30 and the change note).
  out.push(
    ...listed(
      "finished games still showing a TV listing",
      games.filter((g) => g.status === "final" && g.broadcast !== undefined),
    ),
    ...listed(
      "games with a ranking outside 1 to 25",
      games.filter((g) => !rankOk(g.home.rank) || !rankOk(g.away.rank)),
    ),
    ...listed(
      "games marked as moved that are not still to be played",
      games.filter((g) => g.status !== "scheduled" && g.scheduleChange !== undefined),
    ),
    ...listed(
      "games not being played that say where a live game stands",
      games.filter((g) => g.status !== "in_progress" && g.liveDetail !== undefined),
    ),
    ...listed(
      "games not over that say how they ended",
      games.filter((g) => g.status !== "final" && g.finalDetail !== undefined),
    ),
    ...listed(
      "games not over that carry a shootout score",
      games.filter(
        (g) =>
          g.status !== "final" && (g.homeShootout !== undefined || g.awayShootout !== undefined),
      ),
    ),
    ...listed(
      "finished games settled on penalties with no shootout score",
      games.filter(
        (g) =>
          g.status === "final" &&
          typeof g.finalDetail === "string" &&
          /pen/i.test(g.finalDetail) &&
          (g.homeShootout === undefined || g.awayShootout === undefined),
      ),
    ),
    ...listed(
      "shootout scores the page would not show as a settled tie",
      games.filter((g) => {
        if (g.homeShootout === undefined && g.awayShootout === undefined) return false;
        const whole = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;
        return (
          !whole(g.homeShootout) || !whole(g.awayShootout) || g.homeShootout === g.awayShootout
        );
        // A shootout on a game whose own score is not level is real: the
        // second leg of a two-legged tie level on aggregate (Guadalajara 2-1
        // Cruz Azul, Dec 13, 2026, then 4-5 on penalties).
      }),
    ),
    ...listed(
      "finished games with an ending the page does not read",
      games.filter(
        (g) =>
          g.status === "final" && typeof g.finalDetail === "string" && !knownEnding(g.finalDetail),
      ),
    ),
  );
  const seen = new Set<string>();
  const twice: AuditGame[] = [];
  for (const g of games) {
    for (const key of [
      `id:${g.providerEventId}`,
      `at:${g.home.name}|${g.away.name}|${String(g.startsAt)}`,
    ]) {
      if (seen.has(key)) {
        twice.push(g);
        break;
      }
    }
    seen.add(`id:${g.providerEventId}`);
    seen.add(`at:${g.home.name}|${g.away.name}|${String(g.startsAt)}`);
  }
  out.push(...listed("games listed twice", twice));

  if (standings) {
    // A table's rows (P62): every row names a team once and has a place.
    for (const group of standings.groups) {
      const rows = group.rows as readonly { team?: unknown; rank?: unknown }[];
      const names = rows.map((r) => (typeof r.team === "string" ? r.team.trim() : ""));
      const unnamed = names.filter((n) => n === "").length;
      const twice = [...new Set(names.filter((n, i) => n !== "" && names.indexOf(n) !== i))];
      const unplaced = rows.filter(
        (r) => !(typeof r.rank === "number" && Number.isInteger(r.rank) && r.rank >= 1),
      ).length;
      if (unnamed > 0) out.push(`${group.name}: ${String(unnamed)} rows without a team name`);
      if (twice.length > 0) {
        out.push(`${group.name}: teams listed twice: ${twice.slice(0, NAMED).join("; ")}`);
      }
      if (unplaced > 0) out.push(`${group.name}: ${String(unplaced)} rows without a place`);
    }
    const empty = standings.groups.filter((g) => g.rows.length === 0).map((g) => g.name);
    if (standings.groups.length === 0) out.push("standings stored with no table");
    if (empty.length > 0) out.push(`empty standings tables: ${empty.slice(0, NAMED).join("; ")}`);
  }
  return out;
}
