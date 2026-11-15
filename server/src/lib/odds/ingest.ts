/**
 * Task 001 (D-152) — the ingest loop, provider and store both injected.
 *
 * For every planned timestamp not already on file: fetch the snapshot,
 * match its events to the schedule, derive the rows, hand them to the sink
 * in one write, then stop when the provider's remaining credits fall to
 * the floor. The live path is the same write with the current board. Pure
 * apart from the two interfaces, so the loop is tested with fakes.
 */

import type { DeVigMethod } from "./convert.ts";
import { matchEvents, type MatchResult } from "./game-match.ts";
import type { HistoricalOddsProvider, OddsSnapshot } from "./provider.ts";
import { deriveRows, type DerivedRows, type MatchedGame } from "./rows.ts";
import type { CanonicalGame } from "./schedule.ts";

export interface IngestSink {
  /** Was this requested timestamp already fetched (resume support)? */
  alreadyFetched(requestedAtMs: number): Promise<boolean>;
  /** Persist one snapshot: mappings, raw, no-vig, consensus, fetch ledger. */
  write(snapshot: OddsSnapshot, matches: MatchResult[], derived: DerivedRows): Promise<void>;
}

export interface IngestOptions {
  provider: HistoricalOddsProvider;
  sink: IngestSink;
  games: readonly CanonicalGame[];
  /** Unix ms, ascending. */
  timestamps: readonly number[];
  /** Stop once `creditsRemaining` is at or below this. */
  creditFloor: number;
  method?: DeVigMethod;
  throttleMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

export interface IngestSummary {
  requested: number;
  fetched: number;
  skipped: number;
  /** Timestamps left unfetched when the loop stopped early. */
  remaining: number;
  stoppedAtCreditFloor: boolean;
  unmatchedEvents: number;
  rejected: number;
  creditsRemaining: number | null;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Match one snapshot's events and derive its rows against the schedule. */
export function processSnapshot(
  snapshot: OddsSnapshot,
  games: readonly CanonicalGame[],
  method: DeVigMethod,
): { matches: MatchResult[]; derived: DerivedRows } {
  const byId = new Map(games.map((g) => [g.gameId, g]));
  const matches = matchEvents(snapshot.events, games);
  const map = new Map<string, MatchedGame | null>();
  for (const r of matches) {
    const g = r.canonicalGameId ? byId.get(r.canonicalGameId) : undefined;
    map.set(
      r.providerEventId,
      g ? { gameId: g.gameId, kickoffMs: g.kickoffMs, homeAwaySwapped: r.homeAwaySwapped } : null,
    );
  }
  return { matches, derived: deriveRows(snapshot, map, method) };
}

/** The historical backfill over a plan of timestamps. */
export async function runIngest(opts: IngestOptions): Promise<IngestSummary> {
  const method = opts.method ?? "proportional";
  const sleep = opts.sleep ?? defaultSleep;
  const log = opts.log ?? (() => {});
  const s: IngestSummary = {
    requested: opts.timestamps.length,
    fetched: 0,
    skipped: 0,
    remaining: 0,
    stoppedAtCreditFloor: false,
    unmatchedEvents: 0,
    rejected: 0,
    creditsRemaining: null,
  };
  for (let i = 0; i < opts.timestamps.length; i += 1) {
    const at = opts.timestamps[i];
    if (await opts.sink.alreadyFetched(at)) {
      s.skipped += 1;
      continue;
    }
    const snapshot = await opts.provider.historicalSnapshot(new Date(at));
    const { matches, derived } = processSnapshot(snapshot, opts.games, method);
    await opts.sink.write(snapshot, matches, derived);
    s.fetched += 1;
    s.rejected += snapshot.rejected;
    s.unmatchedEvents += matches.filter((m) => m.status !== "matched").length;
    s.creditsRemaining = snapshot.creditsRemaining;
    log(
      `${new Date(at).toISOString()} → snapshot ${new Date(snapshot.snapshotAt).toISOString()}: ${String(snapshot.events.length)} events, ${String(derived.consensus.length)} consensus rows, credits ${String(snapshot.creditsRemaining ?? "?")}`,
    );
    if (snapshot.creditsRemaining !== null && snapshot.creditsRemaining <= opts.creditFloor) {
      s.stoppedAtCreditFloor = true;
      s.remaining = opts.timestamps.length - i - 1;
      break;
    }
    if (i + 1 < opts.timestamps.length) await sleep(opts.throttleMs ?? 250);
  }
  return s;
}

/** The incremental path: the current board, written through the same sink. */
export async function runLiveIngest(
  provider: HistoricalOddsProvider,
  sink: IngestSink,
  games: readonly CanonicalGame[],
  method: DeVigMethod = "proportional",
): Promise<{ snapshot: OddsSnapshot; matches: MatchResult[]; derived: DerivedRows }> {
  const snapshot = await provider.currentOdds();
  const { matches, derived } = processSnapshot(snapshot, games, method);
  await sink.write(snapshot, matches, derived);
  return { snapshot, matches, derived };
}
