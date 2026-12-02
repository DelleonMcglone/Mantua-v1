/**
 * Task 023 — each position's labels for grouping, from stored data: its
 * account, venue, game and team (Task 013's mapping), the contract type
 * (Task 012), the Task 020 call type and signal version of the trade
 * that opened it, and the Task 021 review label of its thesis. A label
 * that does not exist is "none". Read-only.
 */

import { eq, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { thesisEvents } from "../../db/schema/theses.ts";
import { venueContracts } from "../../db/schema/venue-data-contracts.ts";
import type { AccountPnl } from "./account-pnl.ts";
import type { Row } from "./group.ts";
import type { accountInputs } from "./inputs-read.ts";

type Inputs = Awaited<ReturnType<typeof accountInputs>>;

/**
 * @param db the Drizzle client
 * @param accounts the accounts' P&L at as_of
 * @param i the inputs they were computed from (the mapping and the linked calls)
 * @returns one row per position
 */
export async function labelRows(
  db: DB,
  accounts: readonly AccountPnl[],
  i: Inputs,
): Promise<Row[]> {
  const ids = [...new Set(accounts.flatMap((a) => a.positions.map((p) => p.contractId)))];
  const kinds = new Map<string, string>();
  const reviews = new Map<string, string>();
  if (ids.length > 0) {
    const c = venueContracts;
    for (const r of await db.select().from(c).where(inArray(c.contractId, ids)))
      kinds.set(r.contractId, r.marketKind);
    for (const r of await db
      .select()
      .from(thesisEvents)
      .where(eq(thesisEvents.state, "reviewed"))) {
      const label = (r.detail as { label?: string }).label;
      if (label && ids.includes(r.contractId)) reviews.set(r.contractId, label);
    }
  }
  return accounts.flatMap((a) =>
    a.positions.map((p) => {
      const opened = [...p.pnl.lots, ...p.pnl.realizedEvents.flatMap((e) => e.lots)].find(
        (l) => l.links?.callId !== undefined,
      );
      const call =
        opened?.links?.callId === undefined ? undefined : i.calls.get(opened.links.callId);
      return {
        contractId: p.contractId,
        pnl: p.pnl,
        labels: {
          accountType: a.accountType,
          venue: a.venue,
          account: a.accountId,
          game: i.info.get(p.contractId)?.gameId ?? "unmapped",
          team: i.info.get(p.contractId)?.teamKey ?? "unknown",
          contractType: kinds.get(p.contractId) ?? "unknown",
          callType: call?.call ?? "none",
          signalVersion: call?.signal ?? "none",
          reviewLabel: reviews.get(p.contractId) ?? "none",
        },
      };
    }),
  );
}
