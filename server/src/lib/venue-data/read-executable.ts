/**
 * Task 012 (D-164) — `get_executable_price(contract_id, side, size,
 * as_of)`: the last book stored at or before `as_of` (by our receive
 * time), walked for the size, with staleness from the feed's heartbeat and
 * a flag when a later top-of-book change disagrees with the stored book.
 * Fees are not applied. Operator-only (D-139 condition 2).
 */

import { eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueContracts } from "../../db/schema/venue-data-contracts.ts";
import type { TakeSide } from "./executable.ts";
import { executableView, type ExecutableView } from "./executable-view.ts";
import type { VenueId } from "./model.ts";
import { STALE_MS } from "./read.ts";
import { latestBook, latestHeartbeat, latestTops, n } from "./read-rows.ts";

/**
 * The executable price of a size on one contract, as of a time.
 * @param db the Drizzle client
 * @param contractId the venue contract id
 * @param side buy (take asks) or sell (take bids)
 * @param sizeContracts > 0
 * @param asOf unix ms
 * @returns the view, or null when the contract is unknown
 */
export async function getExecutablePrice(
  db: DB,
  contractId: string,
  side: TakeSide,
  sizeContracts: number,
  asOf: number,
): Promise<ExecutableView | null> {
  const at = new Date(asOf);
  const known = await db
    .select()
    .from(venueContracts)
    .where(eq(venueContracts.contractId, contractId))
    .limit(1);
  const k = known.at(0);
  if (!k) return null;
  const venue = k.venue as VenueId;
  const [book, tops, hb] = await Promise.all([
    latestBook(db, contractId, at),
    latestTops(db, [contractId], at),
    latestHeartbeat(db, venue, at),
  ]);
  const top = tops.at(0);
  return executableView(
    {
      contractId,
      venue,
      book: book
        ? {
            venueTs: book.venueTs.getTime(),
            receivedAt: book.receivedAt.getTime(),
            hash: book.hash,
            source: book.source,
            bids: book.bids as [string, string][],
            asks: book.asks as [string, string][],
          }
        : null,
      top: top
        ? { receivedAt: top.receivedAt.getTime(), bestBid: n(top.bestBid), bestAsk: n(top.bestAsk) }
        : null,
      heartbeat: hb,
    },
    side,
    sizeContracts,
    asOf,
    STALE_MS[venue],
  );
}
