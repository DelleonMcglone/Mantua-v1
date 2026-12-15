/**
 * D-183 — kickoff and final alerts for a schedule league's games.
 *
 * The NFL's live-sync tick reads each game's stored status before it
 * writes and sends a game event for every kickoff and final
 * (live-alerts-run.ts). A schedule league's games are written by the
 * schedule sync instead, so this wraps its store the same way: read the
 * stored statuses, write, then alert everyone holding a position in a game
 * that changed. An alert failing never fails the write; the games matter.
 */
import type { ScheduleStore } from "../schedule/sync.ts";
import type { StatusSnapshot } from "./live-alerts.ts";

export interface GameAlertDeps {
  /** Stored statuses for these games (live-alerts-db.ts `eventStatuses`). */
  statuses: (providerEventIds: readonly string[]) => Promise<StatusSnapshot[]>;
  /** live-alerts-run.ts `runGameEventAlerts`, bound to the database. */
  alert: (
    league: string,
    before: readonly StatusSnapshot[],
    after: Parameters<ScheduleStore["upsertGames"]>[1],
    schedule: { homeFirst: boolean },
  ) => Promise<number>;
  warn: (detail: Record<string, unknown>, message: string) => void;
}

/** The store with game alerts around its writes; `sent()` counts them. */
export function withGameAlerts(
  store: ScheduleStore,
  deps: GameAlertDeps,
): ScheduleStore & { sent: () => number } {
  let sent = 0;
  return {
    ...store,
    sent: () => sent,
    async upsertGames(league, batch) {
      const before = await deps
        .statuses(batch.map((e) => e.providerEventId))
        .catch((err: unknown) => {
          deps.warn({ league: league.leagueId, err }, "schedule-sync: stored statuses unread");
          return null;
        });
      const counts = await store.upsertGames(league, batch);
      if (before) {
        sent += await deps
          .alert(league.leagueId, before, batch, { homeFirst: league.sportId === "soccer" })
          .catch((err: unknown) => {
            deps.warn({ league: league.leagueId, err }, "schedule-sync: game-event push failed");
            return 0;
          });
      }
      return counts;
    },
  };
}
