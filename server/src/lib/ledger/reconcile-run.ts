/**
 * Task 022 — a reconciliation run for one live account, stored. The
 * venue's report is fetched through the account's reader, the ledger is
 * derived at the report's time, and each difference above tolerance is
 * stored as an issue. Runs and issues are insert-only: an issue is
 * resolved by appending the missing or correcting events and running
 * again, never by editing a derived number.
 *
 *  - A paper account has no venue to reconcile against.
 *  - With no approved reader, the run says so and compares nothing.
 *  - A venue outage is recorded as "venue unavailable", with no issues.
 *  - A credential that is not read-only stops the run before any read.
 * Every read of a live account is written to the audit log.
 */

import type { DB } from "../../db/client.ts";
import { errorText } from "../error-text.ts";
import { assertReadOnly, audit } from "./access.ts";
import { balancesAt } from "./balances.ts";
import { positionsAt } from "./positions.ts";
import { ratesOf, statusAt } from "./read.ts";
import { storeRun } from "./reconcile-store.ts";
import { reconcile, type Issue } from "./reconcile.ts";
import { lotMethodAt, portfolioSettingsAt, readPortfolioSettings } from "./settings.ts";
import { eventsOf } from "./store.ts";
import type { Account } from "./types.ts";
import { NO_APPROVED_READER, type VenueAccountReader } from "./venue-report.ts";

export type RunStatus = "matched" | "issues" | "venue unavailable" | "no approved reader" | "paper";
export interface RunResult {
  accountId: string;
  status: RunStatus;
  note: string | null;
  issues: Issue[];
}

/**
 * @param db the Drizzle client
 * @param account the account
 * @param reader the venue's approved reader, or null when none is approved
 * @param now unix ms
 * @param actor who asked (for the audit log)
 */
export async function reconcileAccount(
  db: DB,
  account: Account,
  reader: VenueAccountReader | null,
  now: number,
  actor: string,
): Promise<RunResult> {
  if (account.type === "paper")
    return {
      accountId: account.id,
      status: "paper",
      note: "a paper account has no venue to reconcile against",
      issues: [],
    };
  const store = (status: RunStatus, derived: object, reported: object | null, issues: Issue[]) =>
    storeRun(db, account.id, now, status, derived, reported, issues);
  if (!reader) {
    await store("no approved reader", {}, null, []);
    return {
      accountId: account.id,
      status: "no approved reader",
      note: NO_APPROVED_READER,
      issues: [],
    };
  }
  assertReadOnly(await reader.permissions());
  await audit(
    db,
    actor,
    account.type,
    "reconcile: read the venue's report",
    { venue: account.venue },
    account.id,
  );
  let report;
  try {
    report = await reader.report();
  } catch (e) {
    await store("venue unavailable", {}, null, []);
    return {
      accountId: account.id,
      status: "venue unavailable",
      note: errorText(e).slice(0, 200),
      issues: [],
    };
  }
  const events = await eventsOf(db, account.id);
  const ids = [...new Set(events.flatMap((e) => e.contractId ?? []))];
  const status = await statusAt(db, ids, report.fetchedAt);
  const closed = new Set(ids.filter((id) => ["closed", "settled"].includes(status.get(id) ?? "")));
  const settings = portfolioSettingsAt(readPortfolioSettings(), now);
  const balances = balancesAt(account, events, report.fetchedAt, {
    closed,
    rates: await ratesOf(db),
    treatAsUsd: settings?.treatAsUsd ?? [],
    lockedInOrders: report.lockedInOrders ?? 0,
    method: lotMethodAt(now),
  });
  const positions = positionsAt(events, report.fetchedAt, closed, lotMethodAt(now));
  const issues = reconcile(
    balances,
    positions,
    events,
    report,
    settings?.tolerances ?? { cash: 0, quantity: 0 },
  );
  const derived = {
    cash: balances.cash,
    positions: positions
      .filter((p) => p.quantity !== 0)
      .map((p) => ({ contractId: p.contractId, quantity: p.quantity })),
  };
  await store(
    issues.length ? "issues" : "matched",
    derived,
    { cash: report.cash, positions: report.positions },
    issues,
  );
  return {
    accountId: account.id,
    status: issues.length ? "issues" : "matched",
    note: null,
    issues,
  };
}
