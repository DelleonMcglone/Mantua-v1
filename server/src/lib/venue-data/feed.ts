/**
 * Task 012 (D-164) — the feed for one venue: discover and map contracts,
 * keep their books from REST snapshots and the stream, and record what
 * the storage policy keeps (`feed-events.ts`). The runner drives it:
 * `discover` every 15 minutes, `refresh` (REST) every minute and for every
 * book that needs a resync, `heartbeat` every minute.
 *
 * Followed contracts: every contract in the D-164 families whose game
 * matched the schedule, mapped or in the review queue (so data exists the
 * moment the owner approves a template). A contract whose game did not
 * match is queued for review and not followed.
 */

import type { StreamNotice, VenueAdapter, VenueEvent } from "./adapter.ts";
import { recordEvent, type FeedBooks } from "./feed-events.ts";
import { discoverAndMap } from "./feed-discover.ts";
import { isStale, markDisconnected } from "./live-book.ts";
import type { FeedSink } from "./sink.ts";
import type { ApprovedTemplate } from "./templates.ts";

export interface FeedOptions {
  adapter: VenueAdapter;
  sink: FeedSink;
  now: () => number;
  approved: readonly ApprovedTemplate[];
  /** Least time between two stored full books of one contract; default five minutes. */
  snapshotMinIntervalMs?: number;
}

export class VenueFeed {
  readonly f: FeedBooks;
  connected = false;
  writeErrors = 0;
  private readonly o: FeedOptions;
  private pending: Promise<void> = Promise.resolve();
  private readonly seen = { status: new Map<string, string>(), stats: new Map<string, string>() };
  private readonly stale = new Set<string>();

  constructor(o: FeedOptions) {
    this.o = o;
    this.f = {
      venue: o.adapter.venue,
      ...(o.snapshotMinIntervalMs === undefined
        ? {}
        : { snapshotMinIntervalMs: o.snapshotMinIntervalMs }),
      books: new Map(),
      stored: new Map(),
      write: (fn) => {
        this.pending = this.pending
          .then(() => fn(o.sink))
          .catch(() => {
            this.writeErrors += 1;
          });
      },
    };
  }

  /** Every write queued so far, done. */
  flush(): Promise<void> {
    return this.pending;
  }

  /** Followed contract ids. */
  followed(): string[] {
    return [...this.f.books.keys()];
  }

  /** Followed contracts flagged for a fresh snapshot (a book never seen waits for the minute refresh). */
  needsResync(): string[] {
    return [...this.f.books.values()].filter((b) => b.resync !== null).map((b) => b.contractId);
  }

  /**
   * Discover, map and store contracts for games kicking off in the window.
   * @param window unix ms bounds on the venue's kickoff
   */
  discover(window: { from: number; to: number }) {
    return discoverAndMap(this.o, this.f, this.seen, window);
  }

  /**
   * REST snapshots for these contracts (all followed by default).
   * @param ids contract ids
   */
  async refresh(ids: readonly string[] = this.followed()): Promise<void> {
    try {
      for (const s of await this.o.adapter.snapshot(ids))
        recordEvent(this.f, { type: "book", snapshot: s }, "rest");
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      this.f.write((s) =>
        s.incident(this.f.venue, {
          at: this.o.now(),
          kind: "rest_error",
          contractId: null,
          detail,
        }),
      );
    }
    await this.flush();
  }

  /** A stream event. */
  onEvent = (e: VenueEvent): void => {
    recordEvent(this.f, e, "stream");
  };

  /** A stream notice: connection state and malformed frames. */
  onNotice = (n: StreamNotice): void => {
    if (n.type === "connected") this.connected = true;
    if (n.type === "disconnected") {
      this.connected = false;
      for (const [id, b] of this.f.books) this.f.books.set(id, markDisconnected(b));
    }
    const detail = n.type === "disconnected" ? n.reason : n.type === "malformed" ? n.detail : null;
    this.f.write((s) =>
      s.incident(this.f.venue, { at: n.at, kind: n.type, contractId: null, detail }),
    );
  };

  /** Record the feed's health; a newly stale book is an incident. */
  async heartbeat(): Promise<void> {
    const at = this.o.now();
    const staleMs = this.o.adapter.capabilities.stalenessMs;
    const staleIds = [...this.f.books.values()]
      .filter((b) => isStale(b, at, staleMs))
      .map((b) => b.contractId);
    for (const id of staleIds) {
      if (!this.stale.has(id))
        this.f.write((s) =>
          s.incident(this.f.venue, { at, kind: "stale", contractId: id, detail: null }),
        );
    }
    this.stale.clear();
    for (const id of staleIds) this.stale.add(id);
    const contracts = this.f.books.size;
    this.f.write((s) =>
      s.heartbeat(this.f.venue, {
        at,
        connected: this.connected,
        contracts,
        fresh: contracts - staleIds.length,
        staleContractIds: staleIds,
      }),
    );
    await this.flush();
  }
}
