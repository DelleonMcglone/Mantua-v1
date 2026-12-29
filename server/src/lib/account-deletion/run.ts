/**
 * Carrying out deletions whose waiting period is over.
 *
 * Order matters. The wallets are checked, then the request passes the point
 * of cancelling, then the login goes, and a day later the records. Each step
 * can be repeated, so a run that dies is picked up by the next one.
 */
import type { DB } from "../../db/client.ts";
import { attestationStanding, BASE_MIN_AGE } from "../eligibility/attestation.ts";
import { readAttestationEvents } from "../eligibility/store.ts";
import { logger } from "../logger.ts";
import { readHoldings } from "./holdings.ts";
import { emailsOf, privyLogin, walletsOf, type LoginApi } from "./login.ts";
import { blockersFor, type Blocker, type Holdings } from "./rules.ts";
import {
  claim,
  deleteWaitlistRows,
  dueRequests,
  eraseAndClose,
  failed,
  hold,
  loginDeleted,
  readAccount,
  release,
  take,
  type DeletionRequest,
} from "./store.ts";

export interface DeletionDeps {
  login: LoginApi;
  holdings: (db: DB, wallets: readonly string[]) => Promise<Holdings>;
  attestations: typeof readAttestationEvents;
}
export const deletionDeps: DeletionDeps = {
  login: privyLogin,
  holdings: readHoldings,
  attestations: readAttestationEvents,
};

/** What went wrong, without the query values or ids an error message can carry. */
function safeError(err: unknown): { name: string; code?: string } {
  if (!(err instanceof Error)) return { name: "unknown" };
  const from = (err.cause ?? err) as { code?: unknown; status?: unknown };
  const code = from.code ?? from.status;
  return {
    name: err.name,
    ...(typeof code === "string" || typeof code === "number" ? { code: String(code) } : {}),
  };
}

export interface Check {
  blockers: Blocker[];
  privyUserId: string;
  /** Every address the account's records may be under. */
  wallets: string[];
}

/** What stands in the way of deleting this account now. */
export async function checkAccount(
  db: DB,
  userId: string,
  deps: DeletionDeps = deletionDeps,
): Promise<Check> {
  const account = await readAccount(db, userId);
  if (!account) throw new Error("account deletion: no such account");
  const linked = walletsOf((await deps.login.accounts(account.privyUserId)) ?? []);
  const holdings = await deps
    .holdings(db, [...new Set([...linked.own, ...account.agentWallets])])
    .catch((err: unknown) => {
      logger.warn({ error: safeError(err) }, "account deletion: wallets could not be read");
      return null;
    });
  const { state } = attestationStanding(await deps.attestations(userId), BASE_MIN_AGE);
  return {
    blockers: blockersFor({
      holdings,
      pendingExecutions: account.pendingExecutions,
      institutionMember: account.institutionMember,
      unreadNetwork: account.unreadNetwork,
      underReview: state === "underage" || state === "invalidated",
    }),
    privyUserId: account.privyUserId,
    wallets: [
      ...new Set([
        ...linked.all,
        ...account.agentWallets,
        ...(account.primaryAddress ? [account.primaryAddress] : []),
      ]),
    ],
  };
}

async function removeLogin(db: DB, id: string, privyUserId: string, deps: DeletionDeps) {
  // The waitlist is keyed by email, which only the login knows.
  const accounts = await deps.login.accounts(privyUserId);
  if (accounts) await deleteWaitlistRows(db, emailsOf(accounts));
  const at = new Date();
  await deps.login.remove(privyUserId);
  await loginDeleted(db, id, at);
}

type Step = "waiting" | "login_deleted" | "erased" | "cancelled";

async function step(db: DB, request: DeletionRequest, deps: DeletionDeps): Promise<Step> {
  if (request.loginDeletedAt) {
    const counts = await eraseAndClose(db, request.id);
    logger.info({ request: request.id, counts }, "account deletion: records erased");
    return "erased";
  }
  if (request.status === "running") {
    if (!request.privyUserId) throw new Error("account deletion: running with no login");
    // An earlier pass stopped here. If the login is gone, only the note of it is missing.
    if ((await deps.login.accounts(request.privyUserId)) === null) {
      await loginDeleted(db, request.id, request.checkedAt ?? new Date());
      return "login_deleted";
    }
    // Otherwise the person could still sign in, and money may have arrived since.
    const again = await checkAccount(db, request.userId, deps);
    if (again.blockers.length > 0) {
      await release(db, request.id, again.blockers);
      return "waiting";
    }
    await removeLogin(db, request.id, request.privyUserId, deps);
    return "login_deleted";
  }
  const check = await checkAccount(db, request.userId, deps);
  if (check.blockers.length > 0) {
    await hold(db, request.id, check.blockers);
    return "waiting";
  }
  if (!(await claim(db, request.id, check.privyUserId, check.wallets))) return "cancelled";
  await removeLogin(db, request.id, check.privyUserId, deps);
  return "login_deleted";
}

/** Take the next step of each due deletion. One that fails never stops the others. */
export async function runDeletions(
  db: DB,
  deps: DeletionDeps = deletionDeps,
  limit = 5,
): Promise<Record<Step | "failed", number>> {
  const done = { waiting: 0, login_deleted: 0, erased: 0, cancelled: 0, failed: 0 };
  for (const request of await dueRequests(db, limit)) {
    try {
      // Two schedules run these passes; only one may act on a request at a time.
      if (!(await take(db, request))) continue;
      done[await step(db, request, deps)] += 1;
    } catch (err) {
      done.failed += 1;
      const error = safeError(err);
      logger.error({ error, request: request.id }, "account deletion: a step failed");
      await failed(db, request.id, [error.name, error.code].filter(Boolean).join(" "));
    }
  }
  return done;
}
