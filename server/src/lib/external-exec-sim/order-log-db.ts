/**
 * EXEC-05 — the simulated order log kept in the database
 * (`simulated_order_events`). SIMULATION ONLY: every event is about a
 * simulated order at a simulated venue.
 *
 * One surface makes this store: the operator's simulated routing of a confirmed
 * trade preview (`preview/routing.ts`, plan B3, off by default); a test holds
 * that. It is the one file of the simulator that may load the app's database
 * layer, and it loads nothing else outside this directory.
 *
 * How it keeps the `ExecLogStore` contract:
 *  - **Written, then confirmed.** One event is one transaction. `append`
 *    resolves after the server has answered COMMIT.
 *  - **One writer per place.** An event goes in at the place after those the
 *    writer has seen, under a primary key of run and place. The second writer
 *    waits for the first one's transaction and is then told of the conflict.
 *  - **Writers take turns.** Every write holds a lock on its run until its
 *    transaction ends. Postgres serves such a lock in the order it was asked
 *    for, so a stop, which takes the next place whatever it is, waits behind
 *    the writes that were there before it and not behind a writer that keeps
 *    writing. The lock is named by a hash of the run id: other runs are not
 *    held up, but for two in some four thousand million that share a name. It
 *    decides only who goes first: the primary key and the trigger decide what
 *    is written, also against a writer that does not take the lock.
 *  - **Unknown outcomes.** Only a COMMIT without an answer leaves one: before
 *    it, nothing can have been kept. Each write carries the writer's id and a
 *    number, so `wrote` can tell this writer's event from another's, and
 *    `placeOf` can find a stop wherever it went.
 *  - **Bounded waits.** The server gives up on a lock or a statement at half
 *    the pool's `query_timeout` or five seconds, whichever is less, so before
 *    the client does. If anything fails the connection is closed, not handed
 *    back: no transaction stays open on a shared one, where later writes
 *    would be lost with it (see `reserveSpendIntent` in `spending-cap.ts`).
 *    A server that has stopped answering is given up on at the first query.
 *    A process that stops in the middle of a write is cut off by the server
 *    after the same time, so it does not keep the others waiting for good.
 *    That ends a connection in use, so every client of a pool given to
 *    `databaseLog` needs an `error` listener, as the app's pool has: without
 *    one the whole process ends.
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
/**
 * How long after an order's expiry an attempt recorded before it may still
 * come to light. `recorded_at` is set inside the insert and seen by others
 * only after the commit, and three waits lie between, each ended by the
 * server after `MAX_WAIT_MS` at the most: the rest of the insert
 * (`statement_timeout`), the pause until the commit is asked for
 * (`idle_in_transaction_session_timeout`), and the commit (a statement too).
 */
export const COMMIT_GRACE_MS = 3 * MAX_WAIT_MS;

/** Every write of a run takes this lock first, held to the end of its transaction. */
const TURN = "SELECT pg_advisory_xact_lock(hashtext('simulated_order_events'), hashtext($1))";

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
      text: `BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = ${wait}; SET LOCAL statement_timeout = ${wait}; SET LOCAL idle_in_transaction_session_timeout = ${wait}`,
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
  /** Name a write as this writer's own, wait for the run's turn, and make it. */
  const write = <T>(ticket: object, run: (c: Client, name: unknown[]) => Promise<T>): Promise<T> =>
    transaction(pool, async (c) => {
      // The server makes the id: this module has no source of randomness.
      writer ??= (await c.query<{ id: string }>("SELECT gen_random_uuid() AS id")).rows[0]?.id;
      writes += 1;
      mine.set(ticket, writes);
      const name = [runId, writer, writes];
      await c.query(TURN, [runId]);
      return run(c, name);
    });
  return {
    append: async (e, after, ticket) => {
      const event = JSON.stringify(encode(copyEvent(e)));
      await write(ticket, async (c, name) => {
        const { rowCount } = await c.query(
          `INSERT INTO simulated_order_events (run_id, writer, write_no, seq, event)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT (run_id, seq) DO NOTHING`,
          [...name, after + 1, event],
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
    appendStop: async (e, ticket) => {
      const event = JSON.stringify(encode(copyEvent(e)));
      return write(ticket, async (c, name) => {
        // Statements of their own, after the lock: each sees all that was committed before it.
        const held = await c.query<{ seq: number }>(
          `SELECT seq FROM simulated_order_events
           WHERE run_id = $1 AND event->>'type' = 'stop' ORDER BY seq LIMIT 1`,
          [runId],
        );
        const first = held.rows.at(0);
        if (first) return { place: first.seq, written: false };
        const { rows } = await c.query<{ seq: number }>(
          `INSERT INTO simulated_order_events (run_id, writer, write_no, seq, event)
           SELECT $1::varchar, $2::uuid, $3::integer, coalesce(max(seq), 0) + 1, $4::jsonb
             FROM simulated_order_events WHERE run_id = $1::varchar
           RETURNING seq`,
          [...name, event],
        );
        const own = rows.at(0);
        if (!own) throw new Error(`simulated order log ${runId}: the stop was not written`);
        return { place: own.seq, written: true };
      });
    },
    placeOf: async (ticket) => {
      const { rows } = await transaction(pool, (c) =>
        c.query<{ seq: number }>(
          `SELECT seq FROM simulated_order_events
           WHERE run_id = $1 AND event->>'type' = 'stop' AND writer = $2 AND write_no = $3`,
          [runId, writer ?? null, mine.get(ticket) ?? null],
        ),
      );
      return rows.at(0)?.seq ?? null;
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

/** Why the runs could not be counted, in words that name the run: fit to be shown to the operator. */
export class RunsRefused extends Error {
  override readonly name = "RunsRefused";
}

interface Row {
  run_id: string;
  seq: number;
  event: unknown;
}
interface Head extends Row {
  /** When the database recorded it, and its clock when the read began: unix ms. */
  ms: number;
  now_ms: number;
}
const HEADS = `SELECT run_id, seq, event, date_part('epoch', recorded_at) * 1000 AS ms,
    date_part('epoch', statement_timestamp()) * 1000 AS now_ms
  FROM simulated_order_events WHERE event->>'type' IN ('intent', 'attempt', 'not_sent', 'timed_out', 'acked')`;

const read = ({ run_id, seq, event }: Row): ExecEvent => {
  try {
    return copyEvent(decode(event) as ExecEvent);
  } catch (e) {
    throw new RunsRefused(
      `event ${String(seq)} of the simulated run ${run_id} cannot be read, and no new run is decided while it counts: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
};

/**
 * What the heads of one run say of each order: whether it may have been sent
 * in time. An attempt that the database recorded after the order's expiry was
 * written by a process that was held up and had lost its turn, and one closed
 * by "not sent" reached nothing: neither counts. Any other may have been
 * sent, whatever was tried after it, and so has an order the venue took. The
 * outcomes are read as `fold` reads them: each is of the latest attempt, and
 * an attempt still open when the next is made stays in doubt.
 */
function sentOf(heads: readonly Head[]) {
  const events = heads.map((h) => ({ e: read(h), ms: h.ms, now: h.now_ms }));
  return events.flatMap(({ e, now }) => {
    if (e.type !== "intent") return [];
    const { validUntil, contractId } = e.intent;
    let tried = false;
    /** An attempt in time whose outcome is not known, or that the venue took. */
    let sent = false;
    /** The latest attempt has no outcome yet, and was in time. */
    let open = false;
    for (const x of events) {
      if (!("key" in x.e) || x.e.key !== e.key) continue;
      if (x.e.type === "attempt") {
        tried = true;
        sent ||= open;
        open = x.ms <= validUntil;
      } else if (x.e.type === "not_sent") open = false;
      else if (x.e.type === "timed_out") {
        sent ||= open;
        open = false;
      } else if (x.e.type === "acked") sent = true;
    }
    const inTime = sent || open;
    return [
      {
        key: e.key,
        contractId,
        unsent: tried && !inTime,
        /** It was not sent, can no longer be, and no attempt in time can still come to light. */
        never: !inTime && validUntil + COMMIT_GRACE_MS <= now,
      },
    ];
  });
}

/** The keys of a run's orders of which no attempt may have been sent in time (`sentOf`). */
export async function databaseUnsent(
  runId: string,
  pool: Pool = db.$client,
): Promise<ReadonlySet<string>> {
  const { rows } = await transaction(pool, (c) =>
    c.query<Head>(`${HEADS} AND run_id = $1 ORDER BY seq`, [runId]),
  );
  return new Set(sentOf(rows).flatMap((o) => (o.unsent ? [o.key] : [])));
}

/**
 * The logs of the runs of one kind that hold an order lately and still
 * matter, by run id, for a caller that must count what other runs bought. A
 * run whose orders are all over (never sent, or only after expiry, and expired, or in a contract
 * that has settled) is left out before the limit is applied. Read-only. By
 * the database's clock.
 * @param prefix what the run ids start with
 * @param days how far back
 * @param most the most runs to read
 * @param settledOf which of some contracts have settled
 * @throws RunsRefused when there are more than `most`, or a log cannot be read whole
 */
export async function databaseRuns(
  prefix: string,
  days: number,
  most: number,
  settledOf: (contractIds: readonly string[]) => Promise<ReadonlySet<string>>,
  pool: Pool = db.$client,
): Promise<Map<string, readonly ExecEvent[]>> {
  const heads = await transaction(pool, (c) =>
    c.query<Head>(
      `${HEADS} AND run_id IN (
         SELECT run_id FROM simulated_order_events
         WHERE starts_with(run_id, $1) AND event->>'type' = 'intent'
           AND recorded_at > clock_timestamp() - make_interval(days => $2::integer))
       ORDER BY run_id, seq`,
      [prefix, days],
    ),
  );
  const byRun = new Map<string, Head[]>();
  for (const h of heads.rows) byRun.set(h.run_id, [...(byRun.get(h.run_id) ?? []), h]);
  const orders = [...byRun].map(([runId, hs]) => ({ runId, of: sentOf(hs) }));
  const settled = await settledOf([
    ...new Set(orders.flatMap((r) => r.of.map((o) => o.contractId))),
  ]);
  const open = orders.filter((r) => r.of.some((o) => !o.never && !settled.has(o.contractId)));
  if (open.length > most)
    throw new RunsRefused(
      `${String(open.length)} earlier simulated runs are in games that have not settled, and at most ${String(most)} can be counted: no new run is decided until some settle`,
    );
  const { rows } = await transaction(pool, (c) =>
    c.query<Row>(
      `SELECT run_id, seq, event FROM simulated_order_events
       WHERE run_id = ANY($1::varchar[]) ORDER BY run_id, seq`,
      [open.map((r) => r.runId)],
    ),
  );
  const logs = new Map<string, ExecEvent[]>(open.map((r) => [r.runId, []]));
  for (const row of rows) {
    const events = logs.get(row.run_id);
    if (row.seq !== (events?.length ?? 0) + 1)
      throw new RunsRefused(
        `event ${String((events?.length ?? 0) + 1)} of the simulated run ${row.run_id} is missing, and no new run is decided while it counts`,
      );
    events?.push(read(row));
  }
  return logs;
}
