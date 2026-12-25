/**
 * Task 027 — the optimism check's evidence for each paper fill of a mode:
 * the first book stored at or after the fill plus the horizon (within ten
 * minutes of it), and the trades from when the order began resting to the
 * horizon. This reads after the fill on purpose: it judges the simulation
 * once it is done and is never used to make a fill. Read-only.
 */

import { and, asc, eq, gt, gte, inArray, isNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simFills, simOrderRests, simOrders } from "../../db/schema/paper-trading.ts";
import { venueBookSnapshots, venueTrades } from "../../db/schema/venue-data-books.ts";
import { micro } from "../pnl/dec.ts";
import { anyVenue } from "../venue-data/read-rows.ts";
import { storedBook } from "./market-read.ts";
import type { FillEvidence } from "./optimism.ts";
import type { Mode } from "./types.ts";

const TEN_MINUTES = 600_000;

/**
 * @param db the Drizzle client
 * @param mode the fills' mode
 * @param horizonMs the settings' optimism horizon
 */
export async function fillEvidence(db: DB, mode: Mode, horizonMs: number): Promise<FillEvidence[]> {
  const fills = await db
    .select()
    .from(simFills)
    .where(eq(simFills.mode, mode))
    .orderBy(asc(simFills.at), asc(simFills.id));
  if (fills.length === 0) return [];
  const ids = [...new Set(fills.map((f) => f.orderId))];
  const orders = new Map(
    (await db.select().from(simOrders).where(inArray(simOrders.id, ids))).map((o) => [o.id, o]),
  );
  const rests = new Map(
    (await db.select().from(simOrderRests).where(inArray(simOrderRests.orderId, ids))).map((r) => [
      r.orderId,
      r,
    ]),
  );
  const out: FillEvidence[] = [];
  for (const f of fills) {
    const o = orders.get(f.orderId);
    if (!o) continue;
    const at = f.at.getTime();
    const h = new Date(at + horizonMs);
    const b = venueBookSnapshots;
    const later = (
      await db
        .select()
        .from(b)
        .where(
          and(
            anyVenue(b.venue),
            eq(b.contractId, f.contractId),
            gte(b.receivedAt, h),
            lte(b.receivedAt, new Date(at + horizonMs + TEN_MINUTES)),
            isNull(b.quarantinedAt),
          ),
        )
        .orderBy(asc(b.receivedAt), asc(b.id))
        .limit(1)
    ).at(0);
    const rest = rests.get(f.orderId);
    const start = rest ? rest.at : o.placedAt;
    const tr = venueTrades;
    const trades = await db
      .select()
      .from(tr)
      .where(
        and(
          anyVenue(tr.venue),
          eq(tr.contractId, f.contractId),
          gt(tr.receivedAt, start),
          lte(tr.receivedAt, h),
          isNull(tr.quarantinedAt),
        ),
      );
    out.push({
      kind: f.liquidity === "maker" ? "resting" : o.kind === "market" ? "market" : "limit_cross",
      venue: o.venue,
      label: o.liquidityLabel ?? "unlabelled",
      contractId: f.contractId,
      side: f.side as "buy" | "sell",
      price: micro(f.price),
      quantity: micro(f.quantity),
      at,
      queueAhead: rest ? micro(rest.queueAhead) : null,
      laterBook: later ? storedBook(later).book : null,
      trades: trades.map((t) => ({
        price: micro(t.price),
        size: t.size === null ? null : micro(t.size),
      })),
    });
  }
  return out;
}
