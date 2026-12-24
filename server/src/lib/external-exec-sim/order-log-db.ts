/**
 * EXEC-05 — the simulated order log kept in the database
 * (`simulated_order_events`). SIMULATION ONLY: every event is about a
 * simulated order at a simulated venue.
 *
 * NOT WIRED IN. Nothing outside tests makes this store; a test holds that.
 * It is the one file of the simulator that may load the app's database
 * layer, and it loads nothing else outside this directory.
 *
 * How it keeps the `ExecLogStore` contract:
 *  - **Written, then confirmed.** One event is one transaction. `append`
 *    resolves after the server has answered COMMIT.
 *  - **One writer per place.** An event goes in at the place after those the
 *    writer has seen, under a primary key of run and place. The second writer
 *    waits for the first one's transaction and is then told of the conflict.
 *  - **Unknown outcomes.** Only a COMMIT without an answer leaves one: before
 *    it, nothing can have been kept. Each write carries the writer's id and a
 *    number, so `wrote` can tell this writer's event from another's.
 *  - **Bounded waits.** The server gives up on a lock or a statement at half
 *    the pool's `query_timeout` or five seconds, whichever is less, so before
 *    the client does. If anything fails the connection is closed, not handed
 *    back: no transaction stays open on a shared one, where later writes
 *    would be lost with it (see `reserveSpendIntent` in `spending-cap.ts`).
 *    A server that has stopped answering is given up on at the first query.
 *  - **The database's clock.** The table sets the time of each row itself, so
 *    `age` compares two times of one clock, whatever its writers' clocks say.
 *  - **Whole or not at all.** A gap in the places, or an event that does not
 *    pass `copyEvent`, refuses the log. Events missing at the end cannot be
 *    seen from the rows that are left; the table's guards are what prevents it.
 *    So one row that the table took and this refuses makes its run unusable
 *    for good, as no row can be taken back. The table's checks refuse all
 *    but these: text wrapped as `$s` that is not valid JSON inside; a key,
 *    reason or operator whose characters fit there but are too many in UTF-16
 *    units; a reason or operator with a rare invisible or unassigned
 *    character. So only this store may write there: it writes none of them.
 */

import { db } from "../../db/client.ts";
import {
  copyEvent,
  LogConflict,
  ODD_TEXT,
  type ExecEvent,
  type ExecLogStore,
} from "./order-log.ts";

type Pool = typeof db.$client;
const connect = (pool: Pool) => pool.connect();
type Client = Awaited<ReturnType<typeof connect>>;

const MAX_WAIT_MS = 5_000;

const refuse = (what: string): never => {
  throw new Error(`simulated order log: ${what}; the log is refused`);
};

/** A value as JSON the database keeps exactly: `decode` gives back an equal one. */
function encode(x: unknown): unknown {
  if (typeof x === "bigint") return { $n: String(x) };
  if (typeof x === "string") return ODD_TEXT.test(x) ? { $s: JSON.stringify(x) } : x;
  if (x === undefined) return { $u: true };
  if (typeof x !== "object" || x === null) return x;
  return Object.fromEntries(
    Object.entries(x).map(([k, v]) => [
      k,
      // Holdings are named by contract ids, which can be any text: pairs, not fields.
      k === "positions"
        ? { $m: Object.entries(v as object).map(([c, n]) => [encode(c), encode(n)]) }
        : encode(v),
    ]),
  );
}

function decode(x: unknown): unknown {
  if (typeof x !== "object" || x === null) return x;
  if (Array.isArray(x)) return refuse("an event holds a list");
  const entries: [string, unknown][] = Object.entries(x);
  const [k, v] = entries[0] ?? ["", null];
  if (entries.length !== 1 || !k.startsWith("$"))
    return Object.fromEntries(entries.map(([name, value]) => [name, decode(value)]));
  if (k === "$n" && typeof v === "string" && /^(?:0|-?[1-9]\d*)$/.test(v)) return BigInt(v);
  if (k === "$s" && typeof v === "string") {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      return refuse("an event holds text that cannot be read");
    }
  }
  if (k === "$u") return undefined;
  if (k === "$m" && Array.isArray(v))
    return Object.fromEntries(
      (v as [unknown, unknown][]).map(([c, n]) => [String(decode(c)), decode(n)]),
    );
  return refuse(`an event holds an unknown value ${k}`);
}

/**
 * Run one short transaction. Every wait in it ends: for a connection by the
 * pool's own timeout, for a lock or a statement by the server, for the server's
 * answer by `query_timeout`.
 */
async function transaction<T>(pool: Pool, run: (c: Client) => Promise<T>): Promise<T> {
  const answer = pool.options.query_timeout;
  if (!answer || !pool.options.connectionTimeoutMillis)
    throw new Error("simulated order log: the pool must bound its queries and its connections");
  const wait = String(Math.max(1, Math.min(MAX_WAIT_MS, Math.floor(answer / 2))));
  const client = await connect(pool);
  let clean = false;
  try {
    const begin = {
      text: `BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = ${wait}; SET LOCAL statement_timeout = ${wait}`,
      // A server that does not answer this takes nothing long: it is given up on sooner.
      query_timeout: Number(wait),
    };
    await client.query(begin);
    const out = await run(client);
    const end = await client.query("COMMIT");
    // A failed transaction answers COMMIT with ROLLBACK, and no error.
    if (end.command !== "COMMIT") throw new Error("simulated order log: the write was rolled back");
    clean = true;
    return out;
  } finally {
    client.release(!clean);
  }
}

/**
 * The log of one run, kept in the database.
 * @param runId names the log: letters, digits and `: _ . -`, at most 100
 * @param pool the app's pool; a test gives its own
 */
export function databaseLog(runId: string, pool: Pool = db.$client): ExecLogStore {
  if (!/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,99}$/.test(runId))
    throw new Error("simulated order log: a run id is letters, digits and : _ . - only");
  let writer: string | undefined;
  let writes = 0;
  const mine = new WeakMap<object, number>();
  return {
    append: async (e, after, ticket) => {
      const event = JSON.stringify(encode(copyEvent(e)));
      await transaction(pool, async (c) => {
        // The server makes the id: this module has no source of randomness.
        writer ??= (await c.query<{ id: string }>("SELECT gen_random_uuid() AS id")).rows[0]?.id;
        writes += 1;
        mine.set(ticket, writes);
        const { rowCount } = await c.query(
          `INSERT INTO simulated_order_events (run_id, seq, writer, write_no, event)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT (run_id, seq) DO NOTHING`,
          [runId, after + 1, writer, writes, event],
        );
        if (rowCount !== 1)
          throw new LogConflict(
            `simulated order log ${runId}: event ${String(after + 1)} was written by another writer`,
          );
      });
    },
    wrote: async (after, ticket) => {
      const { rows } = await transaction(pool, (c) =>
        c.query<{ writer: string; write_no: number }>(
          "SELECT writer, write_no FROM simulated_order_events WHERE run_id = $1 AND seq = $2",
          [runId, after + 1],
        ),
      );
      const row = rows.at(0);
      if (!row) return false;
      if (row.writer === writer && row.write_no === mine.get(ticket)) return true;
      throw new LogConflict(
        `simulated order log ${runId}: event ${String(after + 1)} is another write`,
      );
    },
    readAll: async () => {
      const { rows } = await transaction(pool, (c) =>
        c.query<{ seq: number; event: unknown }>(
          "SELECT seq, event FROM simulated_order_events WHERE run_id = $1 ORDER BY seq",
          [runId],
        ),
      );
      return rows.map(({ seq, event }, i) => {
        if (seq !== i + 1) refuse(`event ${String(i + 1)} is missing`);
        return copyEvent(decode(event) as ExecEvent);
      });
    },
    age: async (place) => {
      const { rows } = await transaction(pool, (c) =>
        c.query<{ ms: number }>(
          `SELECT extract(epoch FROM clock_timestamp() - recorded_at)::float8 * 1000 AS ms
           FROM simulated_order_events WHERE run_id = $1 AND seq = $2`,
          [runId, place],
        ),
      );
      return rows.at(0)?.ms ?? null;
    },
  };
}
