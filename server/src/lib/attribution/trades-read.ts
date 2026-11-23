/**
 * Task 025 — the trades of one account type, from stored data. Each
 * Task 023 realized event is split by the lots it closed: the lot's cost
 * and fees are Task 023's own, and the sale's proceeds and closing fees
 * are shared across the lots by quantity with Task 023's exact `allocate`,
 * so the trades of an event add up to it to the millionth. The execution
 * cost is Task 023's own rule (`execution`). The call linked to the lot's
 * buy is read from Task 020's record; the thesis from Task 021's.
 * Read-only; nothing is recalculated.
 */

import { inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import type { AccountType } from "../ledger/types.ts";
import { accountPnl } from "../pnl/account-pnl.ts";
import { allocate } from "../pnl/dec.ts";
import { accountInputs, lotMethodAt } from "../pnl/inputs-read.ts";
import { parts } from "../pnl/parts.ts";
import { execution } from "../pnl/position-pnl.ts";
import { closingOf, entryCalls, thesesOf } from "./links-read.ts";
import type { Trade } from "./types.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param from the period's start (exclusive), unix ms
 * @param to its end (inclusive): the trades realized in between
 */
export async function tradesIn(
  db: DB,
  type: AccountType,
  from: number,
  to: number,
  now: number = Date.now(),
) {
  const i = await accountInputs(db, type, to, lotMethodAt(now));
  const accounts = i.inputs.map(accountPnl);
  const raw = accounts.flatMap((a) =>
    a.positions.flatMap((p) =>
      p.pnl.realizedEvents
        .filter((c) => c.at > from && c.at <= to)
        .flatMap((c) => {
          const w = c.lots.map((l) => l.quantity);
          const [proceeds, feesClose] = [allocate(c.proceeds, w), allocate(c.feesClose, w)];
          return c.lots.map((l, k) => ({
            a,
            p,
            c,
            l,
            proceeds: proceeds[k] ?? 0n,
            feesClose: feesClose[k] ?? 0n,
          }));
        }),
    ),
  );
  const calls = await entryCalls(
    db,
    raw.flatMap((r) => (r.l.links?.callId === undefined ? [] : [r.l.links.callId])),
  );
  const theses = await thesesOf(
    db,
    raw.flatMap((r) => (r.l.links?.thesisId === undefined ? [] : [r.l.links.thesisId])),
  );
  const gameIds = [...new Set(raw.map((r) => i.info.get(r.p.contractId)?.gameId ?? "unmapped"))];
  const games = gameIds.length
    ? await db.select().from(canonicalGames).where(inArray(canonicalGames.gameId, gameIds))
    : [];
  const trades: Trade[] = [];
  for (const r of raw) {
    const info = i.info.get(r.p.contractId);
    const game = games.find((g) => g.gameId === info?.gameId);
    const entry = r.l.links?.callId === undefined ? undefined : calls.get(r.l.links.callId);
    const thesis = r.l.links?.thesisId === undefined ? undefined : theses.get(r.l.links.thesisId);
    const close = await closingOf(db, r.p.contractId, info?.teamKey ?? "", game ?? null);
    trades.push({
      id: `${r.a.accountId}:${r.p.contractId}:${String(r.l.openedBy)}:${String(r.c.eventId)}`,
      accountType: type,
      accountId: r.a.accountId,
      venue: r.a.venue,
      currency: r.a.currency,
      contractId: r.p.contractId,
      gameId: info?.gameId ?? "unmapped",
      team: info?.teamKey ?? "unknown",
      week: game ? `${String(game.season)} week ${String(game.week)}` : "unmapped",
      season: game ? String(game.season) : "unmapped",
      kind: r.c.kind,
      closedAt: r.c.at,
      openedAt:
        i.inputs.flatMap((x) => x.events).find((e) => e.id === r.l.openedBy)?.venueTime ?? r.c.at,
      quantity: r.l.quantity,
      proceeds: r.proceeds,
      parts: parts(
        r.proceeds,
        r.l.cost,
        r.l.fees + r.feesClose,
        execution(
          [r.l],
          i.inputs.find((x) => x.account.id === r.a.accountId)?.decisionMid ?? new Map(),
        ),
      ),
      eventIds: [r.l.openedBy, ...r.c.eventIds],
      entry: entry?.entry ?? null,
      wait: entry?.wait ?? null,
      preview: r.l.links?.preview ?? null,
      thesis: thesis
        ? {
            id: thesis.id,
            reviewLabel: thesis.reviewLabel,
            invalidatedBefore: thesis.invalidatedAt !== null && thesis.invalidatedAt < r.c.at,
          }
        : null,
      closingPrice: close.price,
      closingConsensus: close.consensus,
    });
  }
  return { trades, accounts, realizedEvents: raw.length };
}
