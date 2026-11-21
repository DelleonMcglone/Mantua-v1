/**
 * Task 012 (D-164) — one discovery pass: read the venue's contracts, map
 * each to the canonical schedule (or the review queue), store contracts,
 * status changes and mappings, and follow every contract whose game
 * matched.
 */

import { follow, type FeedBooks } from "./feed-events.ts";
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
 * @param status last status seen per contract (mutated: only changes are stored)
 * @param window unix ms bounds on the venue's kickoff
 * @returns followed contract ids and the mapped / review counts
 */
export async function discoverAndMap(
  o: DiscoverDeps,
  f: FeedBooks,
  status: Map<string, string>,
  window: { from: number; to: number },
) {
  const at = o.now();
  const contracts = await o.adapter.discover(window);
  const games = await o.sink.games({
    from: window.from - SCHEDULE_MARGIN_MS,
    to: window.to + SCHEDULE_MARGIN_MS,
  });
  const results = contracts.map((c) => mapContract(c, games, o.approved));
  const changed = contracts.filter((c) => status.get(c.contractId) !== c.status);
  for (const c of changed) status.set(c.contractId, c.status);
  const v = f.venue;
  f.write((s) => s.contracts(v, contracts, at));
  f.write((s) =>
    s.statuses(
      v,
      changed.map((c) => ({ contractId: c.contractId, status: c.status, result: null, at })),
    ),
  );
  f.write((s) => s.mappings(v, results));
  for (const r of results) if (r.canonicalGameId !== null) follow(f, r.contractId);
  const mapped = results.filter((r) => r.status === "mapped").length;
  return { followed: [...f.books.keys()], mapped, review: results.length - mapped };
}
