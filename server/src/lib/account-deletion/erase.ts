/**
 * Erasing one account's records, in the caller's transaction. What happens
 * to each table is listed in `coverage.ts`; the tests hold the two together.
 *
 * Records found by wallet address alone are only touched up to the moment
 * the login was deleted: the same outside wallet may have signed up again
 * since, and those rows are the new account's.
 */
import { sql, type SQL } from "drizzle-orm";
import type { DB } from "../../db/client.ts";

export interface EraseInput {
  userId: string;
  /** Lower-case addresses that belonged to the account. */
  wallets: readonly string[];
  loginDeletedAt: Date;
}

/** Tables whose rows carry the account's id and are deleted outright. */
const BY_USER = [
  "chat_sessions",
  "user_preferences",
  "push_subscriptions",
  "push_deliveries",
  "notifications",
  "notification_preferences",
  "legal_acceptances",
  "age_attestation_events",
  "eligibility_decisions",
  "agent_policies",
  "agent_social_profiles",
  "hedge_strategies",
  "paper_portfolios",
  "activity",
  "monitor_alerts",
  "event_alert_settings",
] as const;

/**
 * @returns rows deleted or stripped, per table
 * @throws when any statement fails; the caller's transaction then undoes all of it
 */
export async function eraseRecords(
  tx: Pick<DB, "execute">,
  input: EraseInput,
): Promise<Record<string, number>> {
  const { userId } = input;
  const before = input.loginDeletedAt.toISOString();
  const wallets = sql`ARRAY[${sql.join(
    [sql`NULL`, ...input.wallets.map((w) => sql`${w.toLowerCase()}`)],
    sql`, `,
  )}]::text[]`;
  const counts: Record<string, number> = {};
  const run = async (table: string, statement: SQL) => {
    counts[table] = (counts[table] ?? 0) + ((await tx.execute(statement)).rowCount ?? 0);
  };

  // Lets the two alert tables' guard accept this user's rows, until commit.
  await tx.execute(sql`SELECT set_config('mantua.erasing_user', ${userId}, true)`);
  for (const table of BY_USER) {
    await run(table, sql`DELETE FROM ${sql.identifier(table)} WHERE user_id::text = ${userId}`);
  }
  await run(
    "market_comments",
    sql`DELETE FROM market_comments WHERE lower(address) = ANY(${wallets}) AND created_at <= ${before}::timestamptz`,
  );
  await run(
    "daily_wallet_spend",
    sql`DELETE FROM daily_wallet_spend WHERE lower(wallet_address) = ANY(${wallets})
        AND spend_date <= (${before}::timestamptz AT TIME ZONE 'UTC')::date`,
  );

  await run(
    "support_tickets",
    sql`UPDATE support_tickets SET user_id = NULL, summary = '[deleted]', transcript = '[]'::jsonb
        WHERE user_id = ${userId}`,
  );
  // A row with a transaction is the record of a money movement: its amounts
  // stay. One without is an attempt, and can quote what the person typed.
  await run(
    "mantua_audit_log",
    sql`UPDATE mantua_audit_log SET ip_address = NULL, user_agent = NULL, reason = NULL,
          params = CASE WHEN tx_hash IS NULL THEN '{}'::jsonb ELSE params - 'message' - 'instruction' END
        WHERE lower(wallet_address) = ANY(${wallets}) AND created_at <= ${before}::timestamptz`,
  );
  await run(
    "circle_executions",
    sql`UPDATE circle_executions SET payload = payload - 'auditContext', last_error = NULL
        WHERE user_id = ${userId}`,
  );
  await run(
    "agent_wallets",
    sql`UPDATE agent_wallets SET label = NULL, status = 'closed', updated_at = now()
        WHERE user_id = ${userId}`,
  );
  await run(
    "users",
    sql`UPDATE users SET privy_user_id = ${`erased:${userId}`}, primary_address = NULL, email = NULL,
          updated_at = now()
        WHERE id = ${userId}`,
  );
  return counts;
}
