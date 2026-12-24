/**
 * Plan B2 — a read-only analysis that cannot get in the way of an order.
 *
 * Everything `f` reads goes through ONE pooled connection, one statement
 * at a time, and at most one such analysis runs in this process: the
 * others wait their turn. So however many are asked for, the pool loses a
 * single slot. The reads are one read-only snapshot, so what they say
 * about the ledger agrees with itself, and a statement asked for twice is
 * answered once.
 *
 * When `signal` aborts (the time limit, or a caller that has gone) no
 * further statement is sent and a connection that is still answering one
 * is closed, which frees its slot at once; the statement timeout ends the
 * statement in the database itself.
 */

import { drizzle } from "drizzle-orm/node-postgres";
import type { PoolClient, QueryArrayConfig } from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";

export class Abandoned extends Error {
  constructor() {
    super("the analysis was abandoned");
  }
}

let last: Promise<unknown> = Promise.resolve();

/**
 * @param db the Drizzle client, for its pool
 * @param signal ends the work
 * @param statementMs the longest one statement may run in the database
 * @param f the reads, on the database it is given and no other
 */
export function inOneSlot<T>(
  db: DB,
  signal: AbortSignal,
  statementMs: number,
  f: (one: DB) => Promise<T>,
): Promise<T> {
  const mine = last.then(() => {
    if (signal.aborted) throw new Abandoned();
    return run(db, signal, statementMs, f);
  });
  last = mine.catch(() => undefined);
  return mine;
}

async function run<T>(
  db: DB,
  signal: AbortSignal,
  statementMs: number,
  f: (one: DB) => Promise<T>,
): Promise<T> {
  let give: (e: Error) => void = () => undefined;
  const gone = new Promise<never>((_resolve, reject) => {
    give = reject;
  });
  gone.catch(() => undefined);
  const leave = () => {
    give(new Abandoned());
  };
  signal.addEventListener("abort", leave);
  const connecting = db.$client.connect();
  let client: PoolClient;
  try {
    client = await Promise.race([connecting, gone]);
  } catch (e) {
    signal.removeEventListener("abort", leave);
    // a slot that comes free after this was given up goes straight back
    connecting.then(
      (late) => {
        late.release();
      },
      () => undefined,
    );
    throw e;
  }
  let busy = 0;
  const slot = { released: false };
  const release = (destroy: boolean) => {
    if (slot.released) return;
    slot.released = true;
    signal.removeEventListener("abort", onAbort);
    signal.removeEventListener("abort", leave);
    client.release(destroy);
  };
  const onAbort = () => {
    if (busy > 0) release(true);
  };
  signal.addEventListener("abort", onAbort);
  let queue: Promise<unknown> = Promise.resolve();
  const send = <R>(ask: () => Promise<R>): Promise<R> => {
    const next = queue.then(async () => {
      if (signal.aborted || slot.released) throw new Abandoned();
      busy += 1;
      try {
        // an answer that never comes is not waited for: the next analysis has its turn
        return await Promise.race([ask(), gone]);
      } finally {
        busy -= 1;
      }
    });
    queue = next.catch(() => undefined);
    return next;
  };
  const answered = new Map<string, Promise<unknown>>();
  const query = (q: QueryArrayConfig, values?: unknown[]): Promise<unknown> => {
    const key = JSON.stringify([q.text, q.rowMode, values ?? null]);
    const had = answered.get(key);
    if (had) return had;
    const asked = send(() => client.query(q, values));
    answered.set(key, asked);
    return asked;
  };
  try {
    const ms = String(Math.max(Math.ceil(statementMs), 1));
    await send(() => client.query("begin isolation level repeatable read read only"));
    await send(() => client.query(`set local statement_timeout = ${ms}`));
    const one = drizzle({ client: { query } as unknown as PoolClient, schema });
    // whatever it waits for, it is not waited for past the abort: the next analysis has its turn
    const out = await Promise.race([f(one as unknown as DB), gone]);
    await send(() => client.query("rollback"));
    release(false);
    return out;
  } catch (e) {
    if (!slot.released && !signal.aborted) await client.query("rollback").catch(() => undefined);
    // an unfinished transaction is never given back to the pool
    release(signal.aborted);
    throw e;
  }
}
