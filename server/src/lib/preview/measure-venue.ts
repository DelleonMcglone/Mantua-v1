/**
 * The venue-wide measures a preview rests on, taken before its moment. Each
 * covers a week of the venue's prices, trades or books and takes far longer
 * than the rest of the preview: read after the moment was set, they used up
 * most of the 60 seconds the preview is good for, and its prices were that
 * old when it was shown. The preview then finds them measured
 * (`venue-data/read-once.ts`, which says for how long). Read-only.
 */

import { eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueContracts } from "../../db/schema/venue-data-contracts.ts";
import { venueReliability } from "../liquidity/reliability-read.ts";
import { venueAccuracy } from "../scenarios/read.ts";
import { priceRiskAt } from "../uncertainty/read.ts";

/**
 * @param db the Drizzle client
 * @param contractId the contract to be previewed; an unknown one is left for the preview to refuse
 * @param now unix ms
 */
export async function measureVenueOf(
  db: DB,
  contractId: string,
  now: number = Date.now(),
): Promise<void> {
  const c = (
    await db
      .select({ venue: venueContracts.venue })
      .from(venueContracts)
      .where(eq(venueContracts.contractId, contractId))
      .limit(1)
  ).at(0);
  if (!c) return;
  // a failed read is not kept: the preview makes it again and reports what it finds
  await Promise.allSettled([
    priceRiskAt(db, c.venue, now),
    venueReliability(db, c.venue, now),
    venueAccuracy(db, c.venue, now),
  ]);
}
