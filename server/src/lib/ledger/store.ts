/**
 * Task 022 — the ledger in the database. Events are appended and never
 * changed (a trigger refuses updates and deletes). Appending is
 * idempotent: an event whose venue record id is already in the account's
 * ledger is skipped, so reading a venue's history again adds nothing.
 * Each event is validated before it is written, a reversal against the
 * event it reverses. Record ids and account identifiers are sealed.
 */

import { asc, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { ledgerEvents, portfolioAccounts } from "../../db/schema/portfolio-ledger.ts";
import { invalid } from "./events.ts";
import type { Account, AccountType, LedgerEvent, NewEvent } from "./types.ts";
import type { Vault } from "./vault.ts";

type Row = typeof ledgerEvents.$inferSelect;
const num = (x: string | null): number | null => (x === null ? null : Number(x));

/** A stored row as a ledger event. The venue record id is opened only when a vault is given. */
export function toEvent(r: Row, vault: Vault | null = null): LedgerEvent {
  return {
    id: r.id,
    accountId: r.accountId,
    venue: r.venue,
    type: r.type as LedgerEvent["type"],
    contractId: r.contractId,
    side: r.side as LedgerEvent["side"],
    quantity: num(r.quantity),
    price: num(r.price),
    amount: Number(r.amount),
    currency: r.currency,
    venueTime: r.venueTime.getTime(),
    recordedAt: r.recordedAt.getTime(),
    source: r.source as LedgerEvent["source"],
    venueRecordId: vault && r.venueRecordEnc ? vault.open(r.venueRecordEnc) : null,
    reverses: r.reverses,
    estimated: r.estimated,
    note: r.note,
    links: r.links as LedgerEvent["links"],
  };
}

/**
 * Add an account. The outside identifier (a public wallet address) is sealed; only a short hint is readable.
 * @throws when the account id exists
 */
export async function createAccount(
  db: DB,
  vault: Vault,
  a: Account,
  identifier: string | null = null,
): Promise<void> {
  await db.insert(portfolioAccounts).values({
    id: a.id,
    type: a.type,
    venue: a.venue,
    currency: a.currency,
    label: a.label,
    identifierEnc: identifier === null ? null : vault.seal(identifier),
    identifierHint: identifier === null ? null : `…${identifier.slice(-4)}`,
  });
}

/** The accounts of one type. The type is required: paper and live are never listed together. */
export async function accountsOf(db: DB, type: AccountType): Promise<Account[]> {
  const rows = await db.select().from(portfolioAccounts).where(eq(portfolioAccounts.type, type));
  return rows.map((r) => ({
    id: r.id,
    type: r.type as AccountType,
    venue: r.venue,
    currency: r.currency,
    label: r.label,
  }));
}

/** One account's events, in the order they apply. */
export async function eventsOf(db: DB, accountId: string, vault: Vault | null = null) {
  const rows = await db
    .select()
    .from(ledgerEvents)
    .where(eq(ledgerEvents.accountId, accountId))
    .orderBy(asc(ledgerEvents.venueTime), asc(ledgerEvents.id));
  return rows.map((r) => toEvent(r, vault));
}

/**
 * Append events to the ledger.
 * @returns the ids appended and how many were skipped as already recorded
 * @throws when an event is not valid, its account is unknown or its currency is not the account's
 */
export async function appendEvents(
  db: DB,
  vault: Vault,
  events: readonly NewEvent[],
): Promise<{ appended: number[]; skipped: number }> {
  const appended: number[] = [];
  let skipped = 0;
  for (const e of events) {
    const account = (
      await db.select().from(portfolioAccounts).where(eq(portfolioAccounts.id, e.accountId))
    ).at(0);
    if (!account) throw new Error(`unknown account ${e.accountId}`);
    if (account.currency !== e.currency)
      throw new Error(`the event is in ${e.currency}; the account is in ${account.currency}`);
    const original =
      e.reverses === null
        ? null
        : ((
            await db
              .select()
              .from(ledgerEvents)
              .where(inArray(ledgerEvents.id, [e.reverses]))
          ).at(0) ?? null);
    const why = invalid(e, original ? toEvent(original) : null);
    if (why.length > 0) throw new Error(`not a valid ${e.type} event: ${why.join("; ")}`);
    const rows = await db
      .insert(ledgerEvents)
      .values({
        accountId: e.accountId,
        venue: e.venue,
        type: e.type,
        contractId: e.contractId,
        side: e.side,
        quantity: e.quantity === null ? null : String(e.quantity),
        price: e.price === null ? null : String(e.price),
        amount: String(e.amount),
        currency: e.currency,
        venueTime: new Date(e.venueTime),
        source: e.source,
        venueRecordEnc: e.venueRecordId === null ? null : vault.seal(e.venueRecordId),
        venueRecordKey: e.venueRecordId === null ? null : vault.tag(e.venueRecordId),
        reverses: e.reverses,
        estimated: e.estimated,
        note: e.note,
        links: e.links,
      })
      // only a repeated venue record is skipped; any other conflict (a second reversal) is an error
      .onConflictDoNothing({
        target: [ledgerEvents.accountId, ledgerEvents.venueRecordKey],
        where: sql`venue_record_key IS NOT NULL`,
      })
      .returning({ id: ledgerEvents.id });
    const id = rows.at(0)?.id;
    if (id === undefined) skipped += 1;
    else appended.push(id);
  }
  return { appended, skipped };
}
