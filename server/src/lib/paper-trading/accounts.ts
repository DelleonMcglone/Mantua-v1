/**
 * Task 027 — paper accounts. Creating one is the owner's choice of a
 * strategy label and a starting capital: a Task 022 paper account, its
 * paper record (mode, strategy, capital) and a deposit event. Several run
 * side by side. "Reset" cancels the old account's working orders, creates
 * a new account with the same strategy, and records that it replaces the
 * old one, which is then archived: it takes no new orders, and nothing in
 * its history is deleted (its open positions still settle). A reset takes the
 * paper order book's turn (`turn.ts`) and is saved whole. Live paper and
 * replay accounts never mix: an account has one mode for life.
 */

import { eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simAccounts } from "../../db/schema/paper-trading.ts";
import { accountsOf, appendEvents, createAccount } from "../ledger/store.ts";
import type { Account } from "../ledger/types.ts";
import type { Vault } from "../ledger/vault.ts";
import { micro, text, ZERO, type Micro } from "../pnl/dec.ts";
import { depositEvent } from "./ledger-events.ts";
import { workingOrders } from "./orders-read.ts";
import { requestCancel } from "./store.ts";
import { latestPaperTime, paperTurn } from "./turn.ts";
import type { Mode } from "./types.ts";

export interface PaperAccount {
  account: Account;
  mode: Mode;
  strategy: string;
  startingCapital: Micro;
  replaces: string | null;
  /** The account that replaced this one, when it was reset. */
  replacedBy: string | null;
}

/** Every paper account of a mode, archived ones included. */
export async function paperAccountsOf(db: DB, mode: Mode): Promise<PaperAccount[]> {
  const rows = await db.select().from(simAccounts).where(eq(simAccounts.mode, mode));
  const accounts = new Map((await accountsOf(db, "paper")).map((a) => [a.id, a]));
  return rows
    .flatMap((r) => {
      const account = accounts.get(r.accountId);
      return account ? [{ r, account }] : [];
    })
    .map(({ r, account }) => ({
      account,
      mode,
      strategy: r.strategy,
      startingCapital: micro(r.startingCapital),
      replaces: r.replaces,
      replacedBy: rows.find((x) => x.replaces === r.accountId)?.accountId ?? null,
    }));
}

/**
 * @param db the Drizzle client
 * @param vault seals record ids (Task 022)
 * @param a the account id, mode, strategy label, starting capital and venue scope
 * @param at when the account opens
 * @returns the new account
 */
export async function createPaperAccount(
  db: DB,
  vault: Vault,
  a: {
    id: string;
    mode: Mode;
    strategy: string;
    capital: Micro;
    venue: string;
    at: number;
    replaces?: string;
    note?: string;
  },
): Promise<Account> {
  if (a.capital <= ZERO) throw new Error("the starting capital must be positive");
  const account: Account = {
    id: a.id,
    type: "paper",
    venue: a.venue,
    currency: "USD",
    label: `${a.mode === "replay" ? "replay" : "paper"} · ${a.strategy}`,
  };
  await createAccount(db, vault, account);
  await db.insert(simAccounts).values({
    accountId: a.id,
    mode: a.mode,
    strategy: a.strategy,
    startingCapital: text(a.capital),
    createdAt: new Date(a.at),
    replaces: a.replaces ?? null,
    note: a.note ?? null,
  });
  await appendEvents(db, vault, [depositEvent(account, a.capital, a.at)]);
  return account;
}

/**
 * Reset: archive the old account and open a new one with the same strategy. It
 * waits for any order being placed, whose cancel is then requested too, and an
 * order that waits for the reset finds the account archived.
 * @param db the Drizzle client
 * @param vault seals record ids
 * @param oldId the account to archive
 * @param r the new account's id, its starting capital (the old one's by default), when (the latest order or engine run recorded, if that is later), and why
 */
export async function resetPaperAccount(
  db: DB,
  vault: Vault,
  oldId: string,
  r: { newId: string; at: number; note: string; capital?: Micro },
): Promise<Account> {
  const old = (await db.select().from(simAccounts).where(eq(simAccounts.accountId, oldId))).at(0);
  if (!old) throw new Error(`no paper account ${oldId}`);
  const mode = old.mode as Mode;
  return paperTurn(db, mode, async (tx) => {
    const done = (await paperAccountsOf(tx, mode)).find((x) => x.account.id === oldId)?.replacedBy;
    if (done) throw new Error(`${oldId} was already reset into ${done}`);
    const at = await latestPaperTime(tx, mode, r.at);
    for (const w of await workingOrders(tx, mode))
      if (w.order.accountId === oldId) await requestCancel(tx, w.order.id, at, "account reset");
    return createPaperAccount(tx, vault, {
      id: r.newId,
      mode,
      strategy: old.strategy,
      capital: r.capital ?? micro(old.startingCapital),
      venue: "polymarket",
      at,
      replaces: oldId,
      note: r.note,
    });
  });
}
