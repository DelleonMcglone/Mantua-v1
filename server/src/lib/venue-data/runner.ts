/**
 * Task 012 (D-164) — the feed's schedule. Discovery every 15 minutes (the
 * stream is reopened when the followed set changes), a REST refresh of
 * every followed book and a heartbeat every minute, and a refresh of any
 * book flagged for resync within a second (each contract retried at most
 * every 10 s). A plain
 * loop over an injected clock, so the schedule is tested without timers.
 */

import type { StreamHandle } from "./adapter.ts";
import type { VenueFeed } from "./feed.ts";
import type { MappingResult } from "./mapping.ts";
import type { VenueContract } from "./model.ts";

export const DISCOVER_EVERY_MS = 15 * 60_000;
export const REFRESH_EVERY_MS = 60_000;
export const TICK_MS = 1_000;
/** One contract's resync is retried at most this often, so a missing book never hammers the venue. */
export const RESYNC_MIN_GAP_MS = 10_000;

export interface RunDeps {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** How long to run. */
  durationMs: number;
  /** REST refresh of every followed book; default `REFRESH_EVERY_MS`. A REST-only venue polls faster. */
  refreshEveryMs?: number;
  /** The kickoff window to discover, recomputed at each discovery. */
  window: () => { from: number; to: number };
  /** Opens the stream for these contracts; absent = REST only. */
  openStream?: (ids: readonly string[]) => StreamHandle;
  /**
   * Runs after each discovery (Task 013: spec and settlement sync). A failure
   * is reported through `onHookError` and never stops the feed.
   */
  afterDiscover?: (r: {
    contracts: readonly VenueContract[];
    results: readonly MappingResult[];
  }) => Promise<void>;
  onHookError?: (e: unknown) => void;
}

/**
 * Run the feed until the deadline.
 * @param feed the venue feed
 * @param d clock, sleep, duration, window and the stream opener
 * @returns how many discoveries, refreshes and resync refreshes ran
 */
export async function runFeed(feed: VenueFeed, d: RunDeps) {
  const end = d.now() + d.durationMs;
  let nextDiscover = d.now();
  let nextRefresh = d.now();
  let stream: StreamHandle | null = null;
  let followed = "";
  const counts = { discoveries: 0, refreshes: 0, resyncs: 0 };
  const tried = new Map<string, number>();
  try {
    while (d.now() < end) {
      if (d.now() >= nextDiscover) {
        const r = await feed.discover(d.window());
        counts.discoveries += 1;
        nextDiscover = d.now() + DISCOVER_EVERY_MS;
        if (d.afterDiscover) {
          await d.afterDiscover(r).catch((e: unknown) => d.onHookError?.(e));
        }
        const key = [...r.followed].sort().join(",");
        if (key !== followed && d.openStream) {
          stream?.close();
          stream = r.followed.length > 0 ? d.openStream(r.followed) : null;
        }
        followed = key;
      }
      if (d.now() >= nextRefresh) {
        await feed.refresh();
        await feed.heartbeat();
        counts.refreshes += 1;
        nextRefresh = d.now() + (d.refreshEveryMs ?? REFRESH_EVERY_MS);
      } else {
        const now = d.now();
        const resync = feed
          .needsResync()
          .filter((id) => now - (tried.get(id) ?? -Infinity) >= RESYNC_MIN_GAP_MS);
        if (resync.length > 0) {
          for (const id of resync) tried.set(id, now);
          await feed.refresh(resync);
          counts.resyncs += 1;
        }
      }
      await d.sleep(TICK_MS);
    }
  } finally {
    stream?.close();
    await feed.flush();
  }
  return counts;
}
