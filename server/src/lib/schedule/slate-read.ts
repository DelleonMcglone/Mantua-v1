/**
 * A schedule league's stored games as the public slate the board reads.
 *
 * It goes through the same whitelist as the NFL slate
 * (`canonicalToPublicSlate`), so provider strings are scrubbed the same
 * way. Two differences: no game carries a probability, because these
 * leagues have no market and no line is stored for them; and a team's
 * abbreviation comes from its `teams` row, because club and college teams
 * are keyed by id, not by abbreviation. A game whose start moved, or that
 * was postponed and is back on, carries a note saying so (P1's change log).
 */
import { anyInPlay } from "../sports/feed-freshness.ts";
import {
  canonicalToPublicSlate,
  sanitizeProviderString,
  type PublicSlate,
} from "../sports/public-slate.ts";
import { RESCHEDULE_MIN_MS } from "./changes.ts";
import { awayBps } from "./line.ts";
import type { RecentChange, ScheduleSlateRead } from "./store.ts";

/** A schedule league's games are synced once a day and, while one is being
 *  played, every few minutes: past these ages the data is labeled delayed. */
export const SCHEDULE_FRESH_IDLE_MS = 36 * 60 * 60_000;
export const SCHEDULE_FRESH_LIVE_MS = 15 * 60_000;

/**
 * What a card says about a game whose schedule changed: its start moved,
 * or it was postponed and is back on. Seconds, like the event's own
 * `startsAt`. `previousStartsAt` is absent when the start did not move.
 */
export interface ScheduleChangeNote {
  kind: "rescheduled" | "resumed";
  previousStartsAt?: number;
  detectedAt: number;
}

/**
 * The note for a game, from its logged changes (oldest first), or null.
 *
 * Only a game still to be played gets one: a postponed or cancelled game
 * already says so in its status, and a move stops mattering once the game
 * has started. The previous start is the one before the game's first
 * logged change in the window, so two moves read as one ("was Saturday"),
 * and a game moved and then moved back gets no note.
 */
export function scheduleChangeNote(
  status: string,
  startsAtMs: number,
  changes: readonly RecentChange[],
): ScheduleChangeNote | null {
  if (status !== "scheduled" || changes.length === 0) return null;
  const last = changes[changes.length - 1];
  const original = changes[0].oldStartsAt.getTime();
  const moved = Math.abs(startsAtMs - original) >= RESCHEDULE_MIN_MS;
  const resumed = changes.some((c) => c.kind === "resumed");
  if (!moved && !resumed) return null;
  return {
    kind: moved ? "rescheduled" : "resumed",
    ...(moved ? { previousStartsAt: Math.floor(original / 1000) } : {}),
    detectedAt: Math.floor(last.detectedAt.getTime() / 1000),
  };
}

/** A college side's national ranking for the game, when it has one. */
const ranked = (rank: number | null | undefined): { rank?: number } =>
  typeof rank === "number" && rank >= 1 && rank <= 25 ? { rank } : {};

/** The stored sportsbook line as the slate serves it, or nothing. */
export function referenceLine(row: {
  lineHomeBps?: number | null;
  lineDrawBps?: number | null;
  lineBook?: string | null;
  lineAt?: Date | null;
}): { referenceLine?: ReferenceLine } {
  if (typeof row.lineHomeBps !== "number") return {};
  const drawBps = typeof row.lineDrawBps === "number" ? row.lineDrawBps : undefined;
  return {
    referenceLine: {
      homeBps: row.lineHomeBps,
      ...(drawBps !== undefined ? { drawBps } : {}),
      awayBps: awayBps({ homeBps: row.lineHomeBps, drawBps }),
      book: row.lineBook ? sanitizeProviderString(row.lineBook).slice(0, 32) : null,
      ...(row.lineAt ? { at: Math.floor(row.lineAt.getTime() / 1000) } : {}),
    },
  };
}

/** A sportsbook's line on a game: a reference, never a Mantua price. */
export interface ReferenceLine {
  homeBps: number;
  drawBps?: number;
  awayBps: number;
  book: string | null;
  /** When it was last read, Unix seconds. */
  at?: number;
}

export function schedulePublicSlate(
  leagueId: string,
  read: ScheduleSlateRead,
  now: number,
  changes: readonly RecentChange[] = [],
): PublicSlate {
  const byGame = new Map<string, RecentChange[]>();
  for (const c of changes) {
    const list = byGame.get(c.providerEventId);
    if (list) list.push(c);
    else byGame.set(c.providerEventId, [c]);
  }
  const slate = canonicalToPublicSlate(leagueId, read, {
    now,
    freshMs: anyInPlay(read.events, now) ? SCHEDULE_FRESH_LIVE_MS : SCHEDULE_FRESH_IDLE_MS,
  });
  return {
    ...slate,
    // Same order as the rows: the conversion maps them one to one.
    events: slate.events.map((event, i) => {
      const row = read.events[i];
      const home = row.homeAbbreviation ?? null;
      const away = row.awayAbbreviation ?? null;
      const note = scheduleChangeNote(
        row.status,
        row.startsAt.getTime(),
        byGame.get(row.providerEventId) ?? [],
      );
      return {
        ...event,
        ...(note ? { scheduleChange: note } : {}),
        // The start is a placeholder: the page says the time is not set.
        ...(row.timeTbd === true && row.status === "scheduled" ? { timeTbd: true } : {}),
        // The bowl, playoff round or tournament the game belongs to.
        ...(row.eventNote ? { note: sanitizeProviderString(row.eventNote).slice(0, 96) } : {}),
        // Where to watch, until the game is over.
        ...(row.broadcast && row.status !== "final"
          ? { broadcast: sanitizeProviderString(row.broadcast).slice(0, 64) }
          : {}),
        // Where a game being played stands ("End of 2nd"), as last read.
        ...(row.liveDetail && row.status === "in_progress"
          ? { liveDetail: sanitizeProviderString(row.liveDetail).slice(0, 32) }
          : {}),
        // How a finished game ended, when past regular time ("Final/OT").
        ...(row.finalDetail && row.status === "final"
          ? { finalDetail: sanitizeProviderString(row.finalDetail).slice(0, 16) }
          : {}),
        // A penalty shootout's score, both sides or neither.
        ...(row.status === "final" &&
        typeof row.homeShootout === "number" &&
        typeof row.awayShootout === "number"
          ? { homeShootout: row.homeShootout, awayShootout: row.awayShootout }
          : {}),
        // The sportsbook line read before the start. A reference, labelled
        // by its book: not a Mantua price, and nothing here is tradable.
        ...referenceLine(row),
        // Neither side's own ground: "home" is only how the feed lists them.
        ...(row.neutralSite === true ? { neutralSite: true } : {}),
        home: {
          ...event.home,
          ...(home ? { abbreviation: sanitizeProviderString(home) } : {}),
          ...ranked(row.homeRank),
        },
        away: {
          ...event.away,
          ...(away ? { abbreviation: sanitizeProviderString(away) } : {}),
          ...ranked(row.awayRank),
        },
      };
    }),
  };
}
