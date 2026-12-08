/**
 * Task 012 (D-164) — one discovery pass: read the venue's contracts, keep
 * the main lines (`main-lines.ts`), map each to the canonical schedule (or
 * the review queue), store contracts, status and statistics changes and
 * mappings, and follow every contract whose game matched.
 */

import { follow, type FeedBooks } from "./feed-events.ts";
import { selectMainLines } from "./main-lines.ts";
import { mapContract } from "./mapping.ts";
import type { VenueAdapter } from "./adapter.ts";
import type { FeedSink } from "./sink.ts";
import type { ApprovedTemplate } from "./templates.ts";

export interface DiscoverDeps {
  adapter: VenueAdapter;
  sink: FeedSink;
  now: () => number;
  approved: readonly ApprovedTemplate[];
}

/** Schedule games are read a day either side of the window: a moved kickoff still matches, and is then reviewed. */
const SCHEDULE_MARGIN_MS = 86_400_000;

/**
 * Discover and map.
 * @param o adapter, sink, clock and approved templates
 * @param f the feed's books and write queue
 * @param seen last status and statistics stored per contract (mutated: only changes are stored)
 * @param window unix ms bounds on the venue's kickoff
 * @returns followed contract ids and the mapped / review counts
 */
export async function discoverAndMap(
  o: DiscoverDeps,
  f: FeedBooks,
  seen: { status: Map<string, string>; stats: Map<string, string> },
  window: { from: number; to: number },
) {
  const at = o.now();
  const contracts = selectMainLines(await o.adapter.discover(window));
  const games = await o.sink.games({
    from: window.from - SCHEDULE_MARGIN_MS,
    to: window.to + SCHEDULE_MARGIN_MS,
  });
  const results = contracts.map((c) => mapContract(c, games, o.approved));
  const changed = contracts.filter((c) => seen.status.get(c.contractId) !== c.status);
  const statsChanged = contracts.filter(
    (c) => seen.stats.get(c.contractId) !== JSON.stringify(c.stats),
  );
  for (const c of statsChanged) seen.stats.set(c.contractId, JSON.stringify(c.stats));
  for (const c of changed) seen.status.set(c.contractId, c.status);
  const v = f.venue;
  f.write((s) => s.contracts(v, contracts, at));
  f.write((s) => s.stats(v, statsChanged, at));
  f.write((s) =>
    s.statuses(
      v,
      changed.map((c) => ({
        contractId: c.contractId,
        status: c.status,
        result: c.result ?? null,
        at,
      })),
    ),
  );
  f.write((s) => s.mappings(v, results));
  // A settled contract has no book left to follow (Kalshi lists recent
  // settlements so their results are stored; Polymarket lists open events only).
  results.forEach((r, i) => {
    if (r.canonicalGameId !== null && contracts[i]?.status !== "settled") follow(f, r.contractId);
  });
  const mapped = results.filter((r) => r.status === "mapped").length;
  return {
    followed: [...f.books.keys()],
    mapped,
    review: results.length - mapped,
    contracts,
    results,
  };
}
