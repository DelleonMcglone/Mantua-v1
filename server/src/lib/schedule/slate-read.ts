/**
 * A schedule league's stored games as the public slate the board reads.
 *
 * It goes through the same whitelist as the NFL slate
 * (`canonicalToPublicSlate`), so provider strings are scrubbed the same
 * way. Two differences: no game carries a probability, because these
 * leagues have no market and no line is stored for them; and a team's
 * abbreviation comes from its `teams` row, because club and college teams
 * are keyed by id, not by abbreviation.
 */
import { anyInPlay } from "../sports/feed-freshness.ts";
import {
  canonicalToPublicSlate,
  sanitizeProviderString,
  type PublicSlate,
} from "../sports/public-slate.ts";
import type { ScheduleSlateRead } from "./store.ts";

/** A schedule league's games are synced once a day and, while one is being
 *  played, every few minutes: past these ages the data is labeled delayed. */
export const SCHEDULE_FRESH_IDLE_MS = 36 * 60 * 60_000;
export const SCHEDULE_FRESH_LIVE_MS = 15 * 60_000;

export function schedulePublicSlate(
  leagueId: string,
  read: ScheduleSlateRead,
  now: number,
): PublicSlate {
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
      return {
        ...event,
        home: home ? { ...event.home, abbreviation: sanitizeProviderString(home) } : event.home,
        away: away ? { ...event.away, abbreviation: sanitizeProviderString(away) } : event.away,
      };
    }),
  };
}
