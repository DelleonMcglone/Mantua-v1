/**
 * Task 022 — who may read what, and how credentials are handled.
 *
 *  - A credential is read from the environment by name and nowhere else.
 *    It is never logged, printed, returned in an error or stored.
 *  - A reader's credential must be read-only. If the venue can list a
 *    key's permissions and they include trading, withdrawal or transfer,
 *    the reader is refused. If the venue cannot list them, that is said,
 *    and such a key is refused too: only public-address reads are allowed
 *    then.
 *  - Private keys and seed phrases are never accepted: a value shaped
 *    like one is refused before use.
 *  - Every read of live account data is recorded in the audit log.
 */

import type { DB } from "../../db/client.ts";
import { portfolioAuditLog } from "../../db/schema/portfolio-ledger.ts";
import type { AccountType } from "./types.ts";

const WRITE = /trad|order|withdraw|transfer|write|sign|admin|full/i;
const PRIVATE_KEY = /^(0x)?[0-9a-fA-F]{64}$/;
const SEED_WORDS = [12, 15, 18, 21, 24];

/** @returns why the value must not be used as a credential, or null */
export function refusedSecret(value: string): string | null {
  const v = value.trim();
  if (PRIVATE_KEY.test(v)) return "a private key is never accepted: use a public address";
  const words = v.split(/\s+/);
  if (SEED_WORDS.includes(words.length) && words.every((w) => /^[a-z]+$/.test(w)))
    return "a seed phrase is never accepted: use a public address";
  return null;
}

/**
 * A credential from the environment. The value is returned to the caller only; it is never part of a message.
 * @param name the variable's name
 * @throws when it is unset, or is shaped like a private key or a seed phrase
 */
export function credentialFromEnv(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const v = env[name];
  if (!v) throw new Error(`${name} is not set: add it to the environment or the secrets manager`);
  const why = refusedSecret(v);
  if (why) throw new Error(`${name}: ${why}`);
  return v;
}

/**
 * @param permissions what the venue says the key may do; null when the venue cannot say
 * @throws when the key can do more than read, or cannot be shown to be read-only
 */
export function assertReadOnly(permissions: readonly string[] | null): void {
  if (permissions === null)
    throw new Error(
      "the venue cannot list this key's permissions, so it cannot be shown to be read-only: read by public address instead",
    );
  const more = permissions.filter((p) => WRITE.test(p));
  if (more.length > 0)
    throw new Error(`the key is not read-only (it has: ${more.join(", ")}): refusing to start`);
}

/**
 * Record a read of account data. Reads of live accounts are always recorded; paper reads are not.
 * @param db the Drizzle client
 * @param actor who read (the authenticated caller's name)
 * @param action what was read
 */
export async function audit(
  db: DB,
  actor: string,
  accountType: AccountType,
  action: string,
  detail: Record<string, string | number | null> = {},
  accountId: string | null = null,
): Promise<void> {
  if (accountType !== "live") return;
  await db.insert(portfolioAuditLog).values({ actor, accountType, accountId, action, detail });
}
