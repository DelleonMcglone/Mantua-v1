/**
 * Erasing one account's records, in the caller's transaction. What happens
 * to each table is listed in `coverage.ts`; the tests hold the two together.
 *
 * An outside wallet can belong to another account too, linked later or
 * signed up again since. Records found by address alone are only touched up
 * to the moment that account began, or the login was deleted.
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

/** What an audit row with a transaction keeps: ids, amounts and directions, never free text. */
const AUDIT_FACTS = [
  "event",
  "jobId",
  "amountUsdc",
  "budgetUsdc",
  "usdValue",
  "stakeUsd",
  "stakeRaw",
  "soldRaw",
  "amount",
  "amountRaw",
  "amountDecimal",
  "amountAtomic",
  "expectedOutRaw",
  "usdcOutRaw",
  "provisionalSpendingUsd",
  "capUsd",
  "dailyCapUsd",
  "comboId",
  "marketId",
  "providerEventId",
  "outcomeIndex",
  "direction",
  "side",
  "legs",
  "closed",
  "mode",
  "tool",
  "action",
  "agentAddress",
  "to",
  "token",
  "symbol",
  "network",
  "contract",
  "circleTxId",
  "approveTxHash",
  "fundTxHash",
  "finalState",
  "strategyId",
  "confirmationId",
  "authorizationId",
  "institutionId",
  "ok",
] as const;

const textArray = (values: readonly string[]) =>
  sql`ARRAY[${sql.join([sql`NULL`, ...values.map((v) => sql`${v}`)], sql`, `)}]::text[]`;

/** The facts in a row's params, also from the chat tools' nested `args`. */
const auditFacts = (params: SQL) => sql`(
  SELECT coalesce(jsonb_object_agg(f.key, f.value), '{}'::jsonb) FROM (
    SELECT * FROM jsonb_each(CASE jsonb_typeof(${params}->'args') WHEN 'object' THEN ${params}->'args' ELSE '{}' END)
    UNION ALL
    SELECT * FROM jsonb_each(CASE jsonb_typeof(${params}) WHEN 'object' THEN ${params} ELSE '{}' END)
  ) f
  WHERE f.key = ANY(${textArray(AUDIT_FACTS)}) AND length(f.value::text) <= 2000
    AND (jsonb_typeof(f.value) <> 'string' OR length(f.value #>> '{}') <= 100))`;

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
  const counts: Record<string, number> = {};
  const run = async (table: string, statement: SQL) => {
    counts[table] = (counts[table] ?? 0) + ((await tx.execute(statement)).rowCount ?? 0);
  };

  // A wallet that was replaced is only named in the account's own records.
  const named = await tx.execute<{ w: string }>(sql`
    SELECT DISTINCT lower(w) AS w FROM (
      SELECT primary_address AS w FROM users WHERE id = ${userId}
      UNION SELECT address FROM agent_wallets WHERE user_id = ${userId}
      UNION SELECT wallet_address FROM circle_executions WHERE user_id = ${userId}
      UNION SELECT wallet_address FROM portfolio_transactions WHERE user_id = ${userId}
      UNION SELECT wallet_address FROM market_positions WHERE user_id = ${userId}
      UNION SELECT wallet_address FROM activity WHERE user_id = ${userId}
    ) a WHERE w IS NOT NULL`);
  const wallets = new Set([
    ...input.wallets.map((w) => w.toLowerCase()),
    ...named.rows.map((r) => r.w),
  ]);
  // Without another account, an hour more: a token issued before the login
  // went still worked that long.
  const mine = sql`(
    SELECT m.w, CASE WHEN count(o.id) = 0 THEN ${before}::timestamptz + interval '1 hour'
                     ELSE least(${before}::timestamptz, min(o.created_at)) END AS until
    FROM unnest(${textArray([...wallets])}) AS m(w)
    LEFT JOIN users o ON lower(o.primary_address) = m.w AND o.id <> ${userId}
      AND o.privy_user_id NOT LIKE 'erased:%'
    WHERE m.w IS NOT NULL GROUP BY m.w) mine`;

  // Lets the alert tables' guards accept this user's rows, until commit.
  await tx.execute(sql`SELECT set_config('mantua.erasing_user', ${userId}, true)`);
  // These rows name a strategy, not a person, so they go before it does.
  await run(
    "mantua_audit_log",
    sql`UPDATE mantua_audit_log SET reason = NULL, ip_address = NULL, user_agent = NULL,
          params = CASE WHEN tx_hash IS NULL THEN jsonb_build_object('strategyId', params->>'strategyId')
            ELSE ${auditFacts(sql`params`)} END
        WHERE params->>'strategyId' IN (SELECT id::text FROM hedge_strategies WHERE user_id = ${userId})`,
  );
  await run(
    "monitor_alert_deliveries",
    sql`DELETE FROM monitor_alert_deliveries d USING monitor_alerts a
        WHERE a.id = d.alert_id AND a.user_id = ${userId}`,
  );
  for (const table of BY_USER) {
    await run(table, sql`DELETE FROM ${sql.identifier(table)} WHERE user_id::text = ${userId}`);
  }
  await run(
    "activity",
    sql`DELETE FROM activity a USING ${mine}
        WHERE a.user_id IS NULL AND lower(a.wallet_address) = mine.w AND a.created_at <= mine.until`,
  );
  await run(
    "market_comments",
    sql`DELETE FROM market_comments c USING ${mine}
        WHERE lower(c.address) = mine.w AND c.created_at <= mine.until`,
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
    sql`UPDATE mantua_audit_log a SET ip_address = NULL, user_agent = NULL, reason = NULL,
          params = CASE WHEN a.tx_hash IS NULL THEN '{}'::jsonb ELSE ${auditFacts(sql`a.params`)} END
        FROM ${mine}
        WHERE lower(a.wallet_address) = mine.w AND a.created_at <= mine.until`,
  );
  await run(
    "circle_executions",
    sql`UPDATE circle_executions SET payload = payload - 'auditContext' - 'ipAddress' - 'userAgent', last_error = NULL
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
