/**
 * The allowance's database half. A question takes a hold before the model
 * is called and settles it afterwards. Holds count, and are taken one at a
 * time under a lock, so questions sent together cannot pass the limit.
 */
import { and, eq, sql } from "drizzle-orm";
import { db as appDb, type DB } from "../../db/client.ts";
import { guestQuestions } from "../../db/schema/guest-questions.ts";
import {
  GUEST_QUESTION_LIMIT,
  GUEST_WINDOW_DAYS,
  HOLD_MINUTES,
  refusalFor,
  type GuestCounts,
  type GuestOutcome,
  type GuestRefusal,
} from "./allowance.ts";
import type { GuestIdentity } from "./identity.ts";

type Reader = Pick<DB, "execute">;
type Who = Pick<GuestIdentity, "guestKey" | "networkKey">;

/** Any constant no other advisory lock in the app uses. */
const LOCK = 940_094;

async function readCounts(on: Reader, who: Who): Promise<GuestCounts> {
  const live = sql`(state = 'held' AND asked_at > now() - make_interval(mins => ${HOLD_MINUTES}))`;
  // Every hold counts here, even one whose request died: it may have cost a model call.
  const spent = sql`(asked_at > now() - interval '24 hours' AND state <> 'failed')`;
  const res = await on.execute<Record<keyof GuestCounts, number>>(sql`
    SELECT
      count(*) FILTER (WHERE guest_key = ${who.guestKey} AND state = 'answered')::int AS answered,
      count(*) FILTER (WHERE guest_key = ${who.guestKey} AND ${live})::int AS held,
      count(*) FILTER (WHERE network_key = ${who.networkKey} AND ${spent})::int AS network,
      count(*) FILTER (WHERE network_key = ${who.networkKey} AND asked_at > now() - interval '24 hours')::int AS attempts,
      count(*) FILTER (WHERE ${spent})::int AS global
    FROM guest_questions
    WHERE asked_at > now() - make_interval(days => ${GUEST_WINDOW_DAYS})`);
  const row = res.rows.at(0);
  if (!row) throw new Error("guest allowance: no counts returned");
  return row;
}

/** @returns how many more questions this browser may ask before signing in */
export async function remainingQuestions(who: Who, db: Reader = appDb): Promise<number> {
  const { answered } = await readCounts(db, who);
  return Math.max(0, GUEST_QUESTION_LIMIT - answered);
}

/** Take a hold for one question, or say why it may not start. */
export async function holdQuestion(
  who: Who,
  db: DB = appDb,
): Promise<{ id: string } | { refused: GuestRefusal }> {
  // Refuse without the lock when nothing is left: a loop of refused
  // requests then never makes other visitors wait.
  const early = refusalFor(await readCounts(db, who));
  if (early) return { refused: early };
  return db.transaction(async (tx) => {
    // The server must give up before the pool's client does (15 s). A wait
    // the client abandons can still be granted later, to a transaction
    // nobody ends; the second limit ends one whose function was frozen.
    await tx.execute(sql`SELECT set_config('lock_timeout', '3s', true),
      set_config('idle_in_transaction_session_timeout', '10s', true)`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK})`);
    const refused = refusalFor(await readCounts(tx, who));
    if (refused) return { refused };
    // The lock can be waited for, and now() is when the transaction began.
    const [row] = await tx
      .insert(guestQuestions)
      .values({
        guestKey: who.guestKey,
        networkKey: who.networkKey,
        askedAt: sql`clock_timestamp()`,
      })
      .returning({ id: guestQuestions.id });
    return { id: row.id };
  });
}

/** Record how a held question ended. A second call changes nothing. */
export async function settleQuestion(
  id: string,
  outcome: GuestOutcome,
  db: Pick<DB, "update"> = appDb,
): Promise<void> {
  await db
    .update(guestQuestions)
    .set({ state: outcome, settledAt: sql`now()` })
    .where(and(eq(guestQuestions.id, id), eq(guestQuestions.state, "held")));
}

/** Delete what the allowance no longer looks at; run by the daily schedule job. */
export async function pruneGuestQuestions(db: Reader = appDb): Promise<number> {
  const res = await db.execute(sql`
    DELETE FROM guest_questions
    WHERE asked_at < now() - make_interval(days => ${GUEST_WINDOW_DAYS})`);
  return res.rowCount ?? 0;
}
