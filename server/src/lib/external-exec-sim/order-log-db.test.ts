/**
 * The simulated order log in a real Postgres. Needs a migrated throwaway
 * database (VENUE_TEST_DATABASE_URL); CI has none, so this file is local
 * evidence and is skipped there. Every run has its own id: nothing is wiped.
 */

import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { getTableConfig } from "drizzle-orm/pg-core";
import pg from "pg";
import { simulatedOrderEvents } from "../../db/schema/simulated-order-events.ts";
import { fold, LogConflict, type ExecEvent, type ExecLogStore } from "./order-log.ts";
import { clockedLog, executor, intent, manualClock, T0, venue } from "./test-kit.ts";
import { EVERY_KIND, fill, logSuite } from "./test-log-suite.ts";
import {
  noRaceTally,
  noTally,
  raceScenario,
  scenario,
  type RaceTally,
  type Tally,
} from "./test-scenario.ts";
import type { Clock } from "./types.ts";

/** Another process: submits order after order until it is refused, opening the log again when it lost it. */
async function submitter(database: string, id: string): Promise<void> {
  const { databaseLog } = await import("./order-log-db.ts");
  const p = new pg.Pool({
    connectionString: database,
    max: 2,
    connectionTimeoutMillis: 5_000,
    query_timeout: 15_000,
  });
  const clock = { now: () => Date.now() };
  const v = venue(clock);
  const open = () => executor(clock, [v], databaseLog(id, p));
  let e = await open();
  let orders = 0;
  let key = 0;
  let ended = "time";
  process.stdout.write("ready\n");
  for (const end = Date.now() + 20_000; Date.now() < end; ) {
    // Refused by the venue's book at once, so no limit fills up.
    const none = { tif: "IOC", limitPriceMicro: 10_000n, validUntil: Date.now() + 60_000 } as const;
    try {
      const r = await e.submit(intent(`${String(process.pid)}-${String(key)}`, none));
      if (r.accepted) orders += 1;
      // The stopping executor ended this one before it was sent. The next one is refused.
      if (r.accepted || r.reason.startsWith("abandoned:")) key += 1;
      else {
        ended = r.reason;
        break;
      }
    } catch (x) {
      if (!(x instanceof LogConflict)) throw x;
      e = await open().catch(open);
    }
  }
  process.stdout.write(`${JSON.stringify({ orders, ended })}\n`);
  await p.end();
  const { db } = await import("../../db/client.ts");
  await db.$client.end();
}

const url = process.env.VENUE_TEST_DATABASE_URL;
if (url) {
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = url;
  process.env.PRIVY_APP_ID ??= "test-stub";
  process.env.PRIVY_APP_SECRET ??= "test-stub";
}

/** Set in a process this file starts: the run it submits orders to, without a pause. */
const SUBMIT_TO = process.env.EXEC_SIM_TEST_SUBMIT_TO;

if (url && SUBMIT_TO) await submitter(url, SUBMIT_TO);
else if (!url)
  void test("the order log in a database", { skip: "VENUE_TEST_DATABASE_URL not set" });
else {
  const { databaseLog } = await import("./order-log-db.ts");
  const { db } = await import("../../db/client.ts");
  type Pool = NonNullable<Parameters<typeof databaseLog>[1]>;
  const pools: pg.Pool[] = [];
  /** A pool as the app's: bounded, with handlers for connections that break. */
  const newPool = (over: pg.PoolConfig = {}): Pool => {
    const p = new pg.Pool({
      connectionString: url,
      max: 5,
      connectionTimeoutMillis: 5_000,
      query_timeout: 15_000,
      ...over,
    });
    p.on("error", () => undefined);
    p.on("connect", (c) => {
      c.on("error", () => undefined);
    });
    pools.push(p);
    return p;
  };
  const pool = newPool();
  /** A name no other test run has: not a secret, so no need of `node:crypto`. */
  let names = 0;
  const unique = (): string =>
    `${String(process.pid)}-${Date.now().toString(36)}-${String((names += 1))}`;
  const run = (): string => `test:${unique()}`;
  after(async () => {
    for (const p of [...pools, db.$client]) await p.end();
  });

  const stop = (reason: string): ExecEvent => ({ type: "stop", reason, at: T0 });
  const count = async (id: string): Promise<number> =>
    (await pool.query("SELECT 1 FROM simulated_order_events WHERE run_id = $1", [id])).rowCount ??
    0;
  /** Connections of this database that hold a transaction open and do nothing in it. */
  const idleInTransaction = async (app: string): Promise<number> =>
    (
      await pool.query(
        "SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND state LIKE 'idle in transaction%'",
        [app],
      )
    ).rowCount ?? 0;

  /** The database log of one new run, by the clock of a test: the database's own clock cannot be moved. */
  const byClock = (clock?: Clock) => {
    const id = run();
    const times = new Map<number, number>();
    return (): ExecLogStore =>
      clock ? clockedLog(databaseLog(id, pool), clock, times) : databaseLog(id, pool);
  };
  logSuite("database log", byClock);

  const SEEDS = 600;
  void test(`${String(SEEDS)} seeded failure schedules against the database log, opened again at each restart: every property of the 600 on the memory log`, async () => {
    const total = noTally();
    // A few at a time: each has its own run and clock, and the file must end well before the watchdog.
    let next = 1;
    const worker = async () => {
      while (next <= SEEDS) {
        const r = await scenario(next++, byClock);
        for (const k of Object.keys(total) as (keyof Tally)[]) total[k] += r[k];
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    for (const [k, n] of Object.entries(total))
      if (k !== "landedAfterWriteOff") assert.ok(n > 0, k);
    assert.ok(total.orders > 100 && total.fills > 50, JSON.stringify(total));
  });

  const RACES = 60;
  void test(`${String(RACES)} seeded schedules of three executors on one database log with overlapping calls, failing writes and dying processes`, async () => {
    const total = noRaceTally();
    for (let seed = 1; seed <= RACES; seed++) {
      const r = await raceScenario(seed, byClock);
      for (const k of Object.keys(total) as (keyof RaceTally)[]) total[k] += r[k];
    }
    for (const [k, n] of Object.entries(total)) assert.ok(n > 0, k);
  });

  void test("by default the store uses the app's own pool", async () => {
    const id = run();
    await databaseLog(id).append(stop("app"), 0, {});
    assert.deepEqual(await databaseLog(id, pool).readAll(), [stop("app")]);
  });

  void test("runs are apart: the same place, key and venue in two of them", async () => {
    const [a, b] = [databaseLog(run(), pool), databaseLog(run(), pool)];
    await fill(a, EVERY_KIND);
    await fill(b, EVERY_KIND.slice(0, 2));
    assert.equal((await b.readAll()).length, 2);
    for (const bad of ["", " a", "a b", "x".repeat(101), "a\n", "é", "-a"])
      assert.throws(() => databaseLog(bad, pool), /a run id is/);
    assert.ok(databaseLog("x".repeat(100), pool));
  });

  // ── the table ──────────────────────────────────────────────────────────

  const insert = (id: string, seq: number, event: unknown, extra = "") =>
    pool.query(
      `INSERT INTO simulated_order_events AS t (run_id, seq, writer, write_no, event)
       VALUES ($1, $2, gen_random_uuid(), 1, $3) ${extra}`,
      [id, seq, JSON.stringify(event)],
    );

  void test("a written event cannot be changed or removed: UPDATE, DELETE, TRUNCATE, ON CONFLICT DO UPDATE and MERGE are refused", async () => {
    const id = run();
    await fill(databaseLog(id, pool), EVERY_KIND);
    const e = { type: "stop", reason: "x", at: 1 };
    const refused = /simulated_order_events is append-only/;
    const on = "WHERE run_id = $1";
    await assert.rejects(
      pool.query(`UPDATE simulated_order_events SET seq = seq ${on}`, [id]),
      refused,
    );
    await assert.rejects(
      pool.query(`UPDATE simulated_order_events SET recorded_at = now() ${on}`, [id]),
      refused,
    );
    await assert.rejects(pool.query(`DELETE FROM simulated_order_events ${on}`, [id]), refused);
    await assert.rejects(pool.query("TRUNCATE simulated_order_events"), refused);
    await assert.rejects(pool.query("TRUNCATE simulated_order_events CASCADE"), refused);
    await assert.rejects(
      insert(id, 1, e, "ON CONFLICT (run_id, seq) DO UPDATE SET event = excluded.event"),
      refused,
    );
    for (const then of ["UPDATE SET event = t.event", "DELETE"])
      await assert.rejects(
        pool.query(
          `MERGE INTO simulated_order_events t USING (SELECT $1::text AS id) s ON t.run_id = s.id
           WHEN MATCHED THEN ${then}`,
          [id],
        ),
        refused,
      );
    assert.deepEqual(
      await databaseLog(id, pool).readAll(),
      EVERY_KIND.map((x) => ({ ...x })),
    );
  });

  void test("the table refuses a place with no predecessor, a second intent under one key, a second baseline of one venue, and a place taken", async () => {
    const id = run();
    const code = (c: string) => (x: unknown) => (x as { code?: string }).code === c;
    await assert.rejects(insert(id, 2, { type: "stop", reason: "", at: 1 }), /has no predecessor/);
    await assert.rejects(insert(id, 0, { type: "stop", reason: "", at: 1 }), code("23514"));
    const log = databaseLog(id, pool);
    await fill(log, EVERY_KIND.slice(0, 2));
    // The rules the fold holds are held by the table too, whoever writes.
    const [baseline, first] = EVERY_KIND;
    await assert.rejects(log.append(first, 2, {}), code("23505"));
    await assert.rejects(log.append(baseline, 2, {}), code("23505"));
    await assert.rejects(insert(id, 2, { type: "stop", reason: "", at: 1 }), code("23505"));
    await assert.rejects(insert(id, 4, { type: "stop", reason: "", at: 1 }), /has no predecessor/);
    assert.equal(await count(id), 2);
    // A refused write leaves the log usable, and another key and venue are taken.
    await log.append({ ...first, key: "B", intent: intent("B") } as ExecEvent, 2, {});
    await log.append({ ...baseline, venueId: "sim-b" } as ExecEvent, 3, {});
    // The longest key there can be fits the index, whatever its characters take.
    for (const [n, c] of ["€", "k"].entries()) {
      const key = Array.from({ length: 200 }, (_, i) =>
        c === "k" ? "k" : String.fromCodePoint(0x4e00 + ((i * 7_919) % 20_000)),
      ).join("");
      await log.append({ type: "intent", key, intent: intent(key), at: 1 }, 4 + n, {});
    }
    assert.equal(await count(id), 6);
  });

  void test("the table refuses a malformed row: every kind with a field missing or added, an unknown kind, a bad amount, time or name", async () => {
    const id = run();
    await fill(databaseLog(id, pool), EVERY_KIND);
    const { rows } = await pool.query<{ event: Record<string, unknown> }>(
      "SELECT event FROM simulated_order_events WHERE run_id = $1 ORDER BY seq",
      [id],
    );
    const check = (x: unknown): boolean => (x as { code?: string }).code === "23514";
    const kinds = new Set(rows.map((r) => r.event.type));
    assert.equal(kinds.size, 15);
    const other = run();
    const bad = async (event: unknown, what: string): Promise<void> => {
      await assert.rejects(insert(other, 1, event), check, what);
    };
    for (const { event } of rows) {
      const type = String(event.type);
      for (const k of Object.keys(event)) {
        const less = { ...event };
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete less[k];
        await bad(less, `${type} without ${k}`);
      }
      await bad({ ...event, extra: 1 }, `${type} with a field more`);
      for (const at of [-1, "1", null]) await bad({ ...event, at }, `${type} at ${String(at)}`);
      if ("key" in event && type !== "blocked") await bad({ ...event, key: "" }, `${type}: no key`);
      if ("key" in event && type !== "fill" && type !== "blocked")
        await bad({ ...event, key: null }, `${type}: null key`);
      for (const [k, v] of Object.entries(event))
        if (typeof v === "object" && v !== null && "$n" in v)
          for (const amount of [{ $n: "-1" }, { $n: "1.5" }, 5, "5", null])
            await bad({ ...event, [k]: amount }, `${type}.${k} = ${JSON.stringify(amount)}`);
    }
    for (const event of [
      null,
      1,
      "stop",
      [],
      {},
      [{ type: "stop" }],
      { type: "Stop", reason: "", at: 1 },
    ])
      await bad(event, JSON.stringify(event));
    const of = (type: string) => rows.find((r) => r.event.type === type)?.event ?? {};
    await bad({ ...of("intent"), key: "other" }, "an intent under another key");
    const longKey = "k".repeat(201);
    await bad(
      {
        ...of("intent"),
        key: longKey,
        intent: { ...(of("intent").intent as object), key: longKey },
      },
      "a key too long",
    );
    for (const type of ["attempt", "fill"])
      await bad({ ...of(type), key: longKey }, `${type}: long`);
    // What the reader would refuse, and so make the run unusable for good, the table refuses first.
    for (const reason of [5, null, true, ["x"], { $n: "1" }])
      for (const type of ["stop", "blocked", "abandoned", "written_off"])
        await bad({ ...of(type), reason }, `${type}: reason ${JSON.stringify(reason)}`);
    for (const n of [0, 1.5, "1", null])
      for (const k of ["attempt", "windowMs"])
        await bad({ ...of("attempt"), [k]: n }, `${k} ${String(n)}`);
    for (const [type, k] of [
      ["cursor", "seq"],
      ["baseline", "cursor"],
    ] as const)
      for (const n of [-1, 1.5, "1"])
        await bad({ ...of(type), [k]: n }, `${type}.${k} ${String(n)}`);
    await bad({ ...of("fill"), fill: {} }, "an empty fill");
    await bad(
      { ...of("fill"), fill: { ...(of("fill").fill as object), x: 1 } },
      "a fill's extra field",
    );
    await bad({ ...of("intent"), intent: { key: of("intent").key } }, "an intent of a key only");
    await bad({ ...of("baseline"), venueId: "" }, "a baseline of no venue");
    await bad({ ...of("baseline"), venueId: 5 }, "a baseline of a number");
    await bad({ ...of("baseline"), positions: { $m: {} } }, "holdings that are not a list");
    await bad({ ...of("blocked"), key: 5 }, "a refusal under a number");
    await bad(
      { ...of("fill"), fill: { ...(of("fill").fill as object), qty: { $n: "-1" } } },
      "a fill of less than nothing",
    );
    await bad({ ...of("written_off"), operator: "x".repeat(101) }, "an operator's name too long");
    await bad({ ...of("written_off"), reason: "  " }, "a blank reason");
    await bad({ ...of("written_off"), operator: "\n" }, "a blank operator");
    await bad({ ...of("venue_state"), status: "pending" }, "a status no venue gives");
    await bad({ ...of("venue_state"), confirmed: "true" }, "a flag that is text");
    await bad({ ...of("written_off"), reason: "x".repeat(501) }, "a reason too long");
    await bad({ ...of("written_off"), operator: "" }, "no operator");
    assert.equal(await count(other), 0);
    for (const badRun of ["", "a b"]) await assert.rejects(insert(badRun, 1, of("stop")), check);
  });

  void test("the time of a row is the database's, whatever an INSERT says, and is how the store tells an event's age", async () => {
    const id = run();
    await pool.query(
      `INSERT INTO simulated_order_events (run_id, seq, writer, write_no, event, recorded_at)
       VALUES ($1, 1, gen_random_uuid(), 1, '{"type":"stop","reason":"","at":1}', '2001-01-01')`,
      [id],
    );
    const log = databaseLog(id, pool);
    const young = (await log.age?.(1)) ?? Infinity;
    assert.ok(young >= 0 && young < 10_000, String(young));
    await pool.query("SELECT pg_sleep(0.05)");
    assert.ok(((await log.age?.(1)) ?? 0) >= young + 50);
    assert.equal(await log.age?.(2), null);
  });

  void test("a write-off waits by the database's clock too: executors whose clocks say that days have passed are refused until it agrees", async () => {
    const id = run();
    const clock = manualClock();
    const v = venue(clock, { uniqueClientOrderIds: false });
    const a = await executor(clock, [v], databaseLog(id, pool), { landingWindowMs: 200 });
    v.inject({ op: "submit", kind: "delayed_apply", afterCalls: 1_000 });
    await a.submit(intent("A"));
    clock.advance(10 * 86_400_000);
    const b = await executor(clock, [v], databaseLog(id, pool), { landingWindowMs: 200 });
    const ask = { key: "A", reason: "lost", operator: "ops" };
    const early = await b.writeOff(ask);
    assert.equal(early.done ? "" : early.reason, "landing_window");
    await pool.query("SELECT pg_sleep(0.45)");
    assert.ok((await b.writeOff(ask)).done);
  });

  void test("a session's temporary table or search path does not mislead the guard about an event's predecessor", async () => {
    const id = run();
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try {
      await c.query("CREATE TEMP TABLE simulated_order_events (run_id text, seq int)");
      await c.query("INSERT INTO pg_temp.simulated_order_events VALUES ($1, 4)", [id]);
      for (const path of ["pg_temp, public", "public, pg_temp", "pg_temp"]) {
        await c.query(`SET search_path = ${path}`);
        await assert.rejects(
          c.query(
            `INSERT INTO public.simulated_order_events (run_id, seq, writer, write_no, event)
             VALUES ($1, 5, gen_random_uuid(), 1, '{"type":"stop","reason":"","at":1}')`,
            [id],
          ),
          /has no predecessor/,
          path,
        );
      }
    } finally {
      await c.end();
    }
  });

  void test("the table says it is simulated, and its schema file has its columns", async () => {
    const { rows } = await pool.query<{ note: string }>(
      "SELECT obj_description('simulated_order_events'::regclass) AS note",
    );
    assert.match(rows[0]?.note ?? "", /^SIMULATION ONLY/);
    const cols = await pool.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'simulated_order_events' ORDER BY ordinal_position",
    );
    const t = getTableConfig(simulatedOrderEvents);
    assert.equal(t.name, "simulated_order_events");
    assert.deepEqual(
      t.columns.map((c) => c.name),
      cols.rows.map((c) => c.column_name),
    );
  });

  void test("the migration can be run again over a table in use", async () => {
    const id = run();
    await fill(databaseLog(id, pool), EVERY_KIND);
    const dir = new URL("../../../drizzle/migrations/", import.meta.url);
    const journal = JSON.parse(readFileSync(new URL("meta/_journal.json", dir), "utf8")) as {
      entries: { tag: string }[];
    };
    const tag = journal.entries.find((e) => e.tag.endsWith("_simulated_order_events"))?.tag;
    const sql = readFileSync(new URL(`${tag ?? ""}.sql`, dir), "utf8");
    for (const s of sql.split("--> statement-breakpoint")) await pool.query(s);
    assert.equal((await databaseLog(id, pool).readAll()).length, EVERY_KIND.length);
    await assert.rejects(pool.query("TRUNCATE simulated_order_events"), /append-only/);
  });

  // ── a log that was tampered with ───────────────────────────────────────

  /** Change rows behind the guards, as only the table's owner can. */
  const tamper = async (sql: string, args: unknown[]): Promise<void> => {
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try {
      await c.query("SET session_replication_role = replica");
      await c.query(sql, args);
    } finally {
      await c.end();
    }
  };

  void test("a missing or unreadable event refuses the whole log, and no executor starts from it", async () => {
    const set =
      "UPDATE simulated_order_events SET event = event || $2 WHERE run_id = $1 AND seq = 3";
    for (const [what, sql, args] of [
      ["the first gone", "DELETE FROM simulated_order_events WHERE run_id = $1 AND seq = 1", []],
      ["one gone", "DELETE FROM simulated_order_events WHERE run_id = $1 AND seq = 3", []],
      // Malformed in a way the table's checks do not see.
      ["text that is not JSON", set, [{ reason: { $s: '"\\x"' } }]],
    ] as const) {
      const id = run();
      const v = venue(manualClock());
      const e = await executor(manualClock(), [v], databaseLog(id, pool));
      await e.submit(intent("no", { userEligible: false }));
      await e.submit(intent("no", { userEligible: false }));
      await e.submit(intent("A"));
      assert.equal((await databaseLog(id, pool).readAll())[2]?.type, "blocked");
      await tamper(sql, [id, ...args.map((a) => JSON.stringify(a))]);
      await assert.rejects(databaseLog(id, pool).readAll(), /the log is refused/, what);
      await assert.rejects(executor(manualClock(), [v], databaseLog(id, pool)), /refused/, what);
    }
  });

  void test("the store refuses what the table's checks refuse too, should a row get past them", async () => {
    const id = run();
    await databaseLog(id, pool).append(EVERY_KIND[0], 0, {});
    for (const [what, over] of [
      ["a number for text", { venueId: { $s: "5" } }],
      ["text that is not JSON", { venueId: { $s: "{" } }],
      ["a value with more in it", { venueId: { $s: '"a"', x: 1 } }],
      ["an unknown value", { positions: { $m: [["c", { $x: "1" }]] } }],
      ["a list", { positions: { $m: [["c", ["1"]]] } }],
      ["a number written another way", { cashMicro: { $n: "007" } }],
    ] as const) {
      const p = Object.create(pool, {
        connect: {
          value: async () => {
            const c = await pool.connect();
            return {
              query: async (q: string, args?: unknown[]) => {
                const out: unknown = await c.query(q, args);
                // A query of several statements gives a list of results.
                for (const r of [out].flat() as { rows: { event?: object }[] }[])
                  for (const row of r.rows) if (row.event) Object.assign(row.event, over);
                return out;
              },
              release: (destroy?: boolean) => {
                c.release(destroy);
              },
            };
          },
        },
      }) as Pool;
      await assert.rejects(databaseLog(id, p).readAll(), /the log is refused/, what);
    }
  });

  void test("whatever row the table takes, the store reads: every value of every kind of event replaced by others", async () => {
    const id = run();
    await fill(databaseLog(id, pool), EVERY_KIND);
    const { rows } = await pool.query<{ event: Json }>(
      "SELECT event FROM simulated_order_events WHERE run_id = $1 ORDER BY seq",
      [id],
    );
    type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
    const others: Json[] = [
      ...[null, true, 5, 0, -1, 1.5, 2 ** 53, 1e300, "", "x", "5", " ", "k".repeat(201)],
      ...["buy", "maker", "IOC", "open", "\u00a0", "a\nb", "a\u200bb", "a\u2028"],
      ...["0", "1", "-1", "007", "1.5", "", "1000000", "1000000000", "1000000001"].map(($n) => ({
        $n,
      })),
      ...["5", "{", '""', '"a"', '"a\\u0000"', "null"].map(($s) => ({ $s })),
      ...[{ $u: true }, { $u: 1 }, { $x: "1" }, { $n: "1", x: 1 }, { $n: 1 }, {}, [], ["x"]],
      ...[[], {}, [["c", { $n: "1" }]], [["", { $n: "1" }]], [["c"]], [["c", 1]]].map(($m) => ({
        $m,
      })),
      { $m: [["c", { $n: "1" }, 1]] },
      {
        $m: [
          ["c", { $n: "1" }],
          [5, { $n: "1" }],
        ],
      },
      { $m: [[{ $s: '"a\\u0000"' }, { $n: "01" }]] },
    ];
    /** The value with each part of it in turn replaced. */
    const changed = (x: Json): Json[] => [
      ...others,
      ...(typeof x === "object" && x !== null && !Array.isArray(x)
        ? Object.entries(x).flatMap(([k, v]) => changed(v).map((y) => ({ ...x, [k]: y })))
        : []),
    ];
    let taken = 0;
    let tried = 0;
    const seen = new Set<string>();
    for (const { event } of rows)
      for (const e of changed(event)) {
        const text = JSON.stringify(e);
        if (seen.has(text)) continue;
        seen.add(text);
        tried += 1;
        const one = run();
        const ok = await insert(one, 1, e).then(
          () => true,
          (x: unknown) => {
            // By a check, not by an error on the way to it.
            assert.equal((x as { code?: string }).code, "23514", `${text}: ${String(x)}`);
            return false;
          },
        );
        if (!ok) continue;
        taken += 1;
        await assert.doesNotReject(databaseLog(one, pool).readAll(), text);
      }
    assert.ok(tried > 4_000 && taken > 200, `${String(tried)} ${String(taken)}`);
  });

  void test("a number no JavaScript number can hold is refused in every field", async () => {
    const id = run();
    await fill(databaseLog(id, pool), EVERY_KIND);
    // Written into the JSON text of the row: JSON.stringify gives null for it.
    const put = (path: string, n: string) =>
      pool.query(
        `INSERT INTO simulated_order_events (run_id, seq, writer, write_no, event)
         SELECT $1, 1, gen_random_uuid(), 1, jsonb_set(event, $2::text[], $3::jsonb)
           FROM simulated_order_events WHERE run_id = $4 AND event #> $2::text[] IS NOT NULL
          ORDER BY seq LIMIT 1`,
        [run(), path, n, id],
      );
    for (const path of [
      "{at}",
      "{intent,validUntil}",
      "{fill,at}",
      "{attempt}",
      "{windowMs}",
      "{seq}",
      "{cursor}",
    ]) {
      assert.equal((await put(path, "1")).rowCount, 1, path);
      for (const n of ["1e400", "-1e400"])
        await assert.rejects(put(path, n), /simulated_order_events_(shape|at)/, `${path} ${n}`);
    }
  });

  void test("what is left: rows the table takes and the store refuses are the ones its header names", async () => {
    const row = {
      type: "written_off",
      key: "A",
      reason: "r",
      operator: "o",
      unreadQty: { $n: "0" },
      at: 1,
    };
    for (const [what, event] of [
      ["wrapped text that is not JSON", { type: "stop", reason: { $s: '"\\x"' }, at: 1 }],
      ["a key of 200 emoji", { type: "absent", key: "🏈".repeat(200), at: 1 }],
      ["an operator of 100 emoji", { ...row, operator: "🏈".repeat(100) }],
      ["an unassigned character", { ...row, reason: "a\u0378" }],
    ] as const) {
      const id = run();
      await insert(id, 1, event);
      await assert.rejects(databaseLog(id, pool).readAll(), what);
    }
  });

  // ── waits and unknown outcomes ─────────────────────────────────────────

  void test("a lock held longer than query_timeout: the write fails in time, no connection stays in a transaction, and later writes are seen by other sessions", async () => {
    const app = `lock-${unique()}`;
    // One connection: if it came back broken, everything after would go through it.
    const small = newPool({ max: 1, query_timeout: 600, application_name: app });
    const id = run();
    const log = databaseLog(id, small);
    await log.append(stop("one"), 0, {});
    const holder = new pg.Client({ connectionString: url });
    await holder.connect();
    try {
      // The place itself is held by a transaction that has not ended, then the whole table is.
      for (const lock of [
        `INSERT INTO simulated_order_events VALUES ('${id}', 2, gen_random_uuid(), 1, '{"type":"stop","reason":"held","at":1}')`,
        "LOCK TABLE simulated_order_events IN ACCESS EXCLUSIVE MODE",
      ]) {
        await holder.query("BEGIN");
        await holder.query(lock);
        const began = Date.now();
        await assert.rejects(log.append(stop("two"), 1, {}), /lock timeout|statement timeout/);
        assert.ok(Date.now() - began < 600, "the client gave up before the server did");
        if (lock.startsWith("LOCK")) {
          await assert.rejects(log.readAll(), /lock timeout|statement timeout/);
          await assert.rejects(log.wrote(1, {}), /lock timeout|statement timeout/);
        }
        assert.equal(await idleInTransaction(app), 0);
        await holder.query("ROLLBACK");
      }
    } finally {
      await holder.end();
    }
    await log.append(stop("two"), 1, {});
    // Seen from another session, so committed: not a write lost in a transaction left open.
    assert.equal(await count(id), 2);
    await small.query("CREATE TEMP TABLE after_the_lock (x int)");
    assert.equal(await idleInTransaction(app), 0);
  });

  void test("an executor whose log is locked sends nothing, and goes on once it is free", async () => {
    const small = newPool({ max: 2, query_timeout: 400 });
    const id = run();
    const clock = manualClock();
    const v = venue(clock);
    const e = await executor(clock, [v], databaseLog(id, small));
    const holder = new pg.Client({ connectionString: url });
    await holder.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE simulated_order_events IN ACCESS EXCLUSIVE MODE");
      await assert.rejects(e.submit(intent("A")));
      await assert.rejects(e.submit(intent("A")));
      assert.equal(v.truth().orders.length, 0);
      await holder.query("ROLLBACK");
    } finally {
      await holder.end();
    }
    const out = await e.submit(intent("A"));
    assert.ok(out.accepted && out.order.filledQty === 10n);
    assert.equal(v.truth().orders.length, 1);
    const again = await executor(clock, [v], databaseLog(id, pool));
    assert.deepEqual(again.state(), e.state());
  });

  void test("a pool without its own time limits is refused: a wait would have no end", async () => {
    for (const over of [{ query_timeout: 0 }, { connectionTimeoutMillis: 0 }]) {
      const log = databaseLog(run(), newPool(over));
      await assert.rejects(log.append(stop("x"), 0, {}), /must bound/);
      await assert.rejects(log.readAll(), /must bound/);
    }
  });

  type Commit = (send: () => Promise<unknown>, c: pg.PoolClient) => Promise<unknown>;
  /** The pool with the nth COMMIT put in a test's hands. */
  const withCommit = (
    nth: number | "all",
    commit: Commit,
    onDestroy?: (end: () => void) => void,
    over: Pool = pool,
  ): Pool => {
    let n = 0;
    return Object.create(over, {
      connect: {
        value: async () => {
          const c = await over.connect();
          return {
            query: (text: string, args?: unknown[]) => {
              if (text !== "COMMIT" || (nth !== "all" && ++n !== nth)) return c.query(text, args);
              return commit(() => c.query("COMMIT"), c);
            },
            release: (destroy?: boolean) => {
              const end = (): void => {
                c.release(destroy);
              };
              if (destroy && onDestroy) onDestroy(end);
              else end();
            },
          };
        },
      },
    }) as Pool;
  };

  void test("COMMIT without an answer: whether it was carried out or not, the executor finds out and the order is placed once", async () => {
    // The first COMMIT is the log's first read, the second the baseline.
    for (const done of [true, false])
      for (let nth = 2; nth <= 8; nth++) {
        const id = run();
        const clock = manualClock();
        const v = venue(clock, { uniqueClientOrderIds: false });
        const cut = withCommit(nth, async (send) => {
          if (done) await send();
          throw new Error("Connection terminated unexpectedly");
        });
        const start = () => executor(clock, [v], databaseLog(id, cut));
        const e = await start().catch(start);
        let out = await e.submit(intent("A")).catch(() => null);
        out ??= await e.submit(intent("A"));
        assert.ok(out.accepted, `${String(done)} ${String(nth)}`);
        await e.reconcile();
        assert.equal(v.truth().orders.length, 1, `${String(done)} ${String(nth)}`);
        const again = await executor(clock, [v], databaseLog(id, pool));
        assert.deepEqual(again.state(), e.state());
        assert.equal(again.order("A")?.filledQty, 10n);
      }
  });

  void test("a COMMIT that is carried out after it was looked for and not found: the next write meets it and is refused, and nothing is sent", async () => {
    const id = run();
    const clock = manualClock();
    const v = venue(clock);
    await executor(clock, [v], databaseLog(id, pool));
    let land: () => Promise<unknown> = () => Promise.resolve();
    let end: (() => void) | undefined;
    // The client has given the connection up; the server has not heard, and still gets the COMMIT.
    const slow = withCommit(
      2,
      (send) => {
        land = send;
        return Promise.reject(new Error("no answer"));
      },
      (e) => {
        if (end) e();
        else end = e;
      },
    );
    const e = await executor(clock, [v], databaseLog(id, slow));
    await assert.rejects(e.submit(intent("A")), /no answer/);
    assert.equal(e.order("A"), null);
    await land();
    end?.();
    assert.equal(await count(id), 2);
    await assert.rejects(e.submit(intent("A")), (x) => x instanceof LogConflict);
    assert.ok(e.lost);
    assert.equal(v.truth().orders.length, 0);
    const next = await executor(clock, [v], databaseLog(id, pool));
    assert.ok((await next.submit(intent("A"))).accepted);
    assert.equal(v.truth().orders.length, 1);
  });

  // ── stops and turns ────────────────────────────────────────────────────

  const halt = { type: "stop", reason: "halt", at: T0 } as const;
  const LOCK = "SELECT pg_advisory_xact_lock(hashtext('simulated_order_events'), hashtext($1))";
  const other = { type: "blocked", key: "k", reason: "r", at: T0 } as const;
  /** Wait until that many connections of an application wait for a lock. */
  const waiting = async (app: string, n: number): Promise<void> => {
    for (const end = Date.now() + 4_000; Date.now() < end; ) {
      const { rowCount } = await pool.query(
        "SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND wait_event = 'advisory'",
        [app],
      );
      if (rowCount === n) return;
    }
    assert.fail(`${String(n)} connections never waited`);
  };

  void test("writers of one run are served in the order they came: a stop goes before every write asked for after it, and no other run waits", async () => {
    const app = `turns-${unique()}`;
    const p = newPool({ max: 8, application_name: app });
    const id = run();
    const log = databaseLog(id, p);
    await log.append(other, 0, {});
    const holder = new pg.Client({ connectionString: url });
    await holder.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(LOCK, [id]);
      const first = log.append(other, 1, {});
      await waiting(app, 1);
      const stopped = log.appendStop(halt, {});
      await waiting(app, 2);
      // Each is queued before the next is asked for: started together, they queue in any order.
      const after: Promise<void>[] = [];
      for (const n of [2, 3, 4]) {
        after.push(log.append(other, n, {}));
        await waiting(app, n + 1);
      }
      const all = Promise.allSettled(after);
      const began = Date.now();
      await databaseLog(run(), p).append(other, 0, {});
      assert.ok(Date.now() - began < 1_000, "another run waited");
      // A read waits for nobody.
      assert.equal((await log.readAll()).length, 1);
      await holder.query("COMMIT");
      await first;
      assert.deepEqual(await stopped, { place: 3, written: true });
      const [two, ...rest] = await all;
      assert.ok(two.status === "rejected" && two.reason instanceof LogConflict);
      assert.deepEqual(
        rest.map((r) => r.status),
        ["fulfilled", "fulfilled"],
      );
    } finally {
      await holder.end();
    }
  });

  void test("a turn that does not come in time: the stop is reported as not recorded, the venue is cleared, and the next call logs it", async () => {
    const small = newPool({ max: 2, query_timeout: 600 });
    const id = run();
    const clock = manualClock();
    const v = venue(clock);
    const e = await executor(clock, [v], databaseLog(id, small));
    await e.submit(intent("A", { tif: "GTC", limitPriceMicro: 300_000n, validUntil: T0 + 1e6 }));
    const holder = new pg.Client({ connectionString: url });
    await holder.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(LOCK, [id]);
      const began = Date.now();
      const r = await e.emergencyStop("halt");
      assert.ok(Date.now() - began < 5_000, String(Date.now() - began));
      assert.deepEqual([...r.unconfirmed].sort(), ["A", "log:stop_not_recorded"]);
      assert.equal(v.truth().orders[0]?.status, "cancelled");
      await assert.rejects(
        databaseLog(id, small).append(stop("x"), 0, {}),
        /lock timeout|statement timeout/,
      );
      await holder.query("ROLLBACK");
    } finally {
      await holder.end();
    }
    assert.deepEqual((await e.emergencyStop("again")).unconfirmed, []);
    assert.deepEqual(e.state(), fold(await databaseLog(id, pool).readAll()));
  });

  void test("a writer that goes silent in the middle of its write is cut off by the server, and the next one gets its turn", async () => {
    const id = run();
    // Before its COMMIT is sent, for good.
    const silent = withCommit(
      1,
      () => new Promise<never>(() => undefined),
      undefined,
      newPool({ query_timeout: 1_000 }),
    );
    void databaseLog(id, silent)
      .append(other, 0, {})
      .catch(() => undefined);
    let held = 0;
    for (const end = Date.now() + 4_000; held === 0 && Date.now() < end; )
      held =
        (
          await pool.query(
            "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted AND classid = hashtext('simulated_order_events')::oid AND objid = hashtext($1)::oid",
            [id],
          )
        ).rowCount ?? 0;
    assert.equal(held, 1);
    assert.deepEqual(await databaseLog(id, pool).appendStop(halt, {}), { place: 1, written: true });
  });

  void test("a stop with an unknown outcome in each phase, alone and behind another executor: in the log once, and the state is the log's", async () => {
    for (const raced of [false, true])
      for (const done of [true, false])
        for (const blind of [false, true]) {
          const what = JSON.stringify({ raced, done, blind });
          const id = run();
          const clock = manualClock();
          const v = venue(clock);
          let n = Infinity;
          const cut = withCommit("all", async (send) => {
            n += 1;
            // The first is the stop's, the second that of the look for it.
            if (n === 1 && done) await send();
            if (n === 1 || (n === 2 && blind)) throw new Error("no answer");
            return send();
          });
          const e = await executor(clock, [v], databaseLog(id, cut));
          await e.submit(
            intent("A", { tif: "GTC", limitPriceMicro: 300_000n, validUntil: T0 + 1e6 }),
          );
          if (raced)
            await (
              await executor(clock, [v], databaseLog(id, pool))
            ).submit(intent("no", { userEligible: false }));
          n = 0;
          const first = await e.emergencyStop("halt");
          assert.equal(v.truth().orders[0]?.status, "cancelled", what);
          if (done && !blind) assert.deepEqual(first.unconfirmed, [], what);
          assert.deepEqual((await e.emergencyStop("again")).unconfirmed, [], what);
          const events = await databaseLog(id, pool).readAll();
          assert.equal(events.filter((x) => x.type === "stop").length, 1, what);
          assert.deepEqual(e.state(), fold(events), what);
        }
  });

  /** Start processes that submit to a run without pause; each promises how it ended. */
  const submitters = async (id: string, n: number) => {
    const env: NodeJS.ProcessEnv = { ...process.env, EXEC_SIM_TEST_SUBMIT_TO: id };
    // Not a part of this test run: its output is ours to read.
    delete env.NODE_TEST_CONTEXT;
    const kids = Array.from({ length: n }, () =>
      spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], {
        env,
        stdio: ["ignore", "pipe", "inherit"],
      }),
    );
    const texts = kids.map(() => "");
    const ended = kids.map(async (kid, i) => {
      await once(kid, "close");
      return JSON.parse(texts[i].trim().split("\n").at(-1) ?? "") as {
        orders: number;
        ended: string;
      };
    });
    await Promise.all(
      kids.map(
        (kid, i) =>
          new Promise<void>((ready) => {
            kid.stdout.on("data", (d: Buffer) => {
              texts[i] += d.toString();
              if (texts[i].includes("ready")) ready();
            });
          }),
      ),
    );
    return Promise.all(
      ended.map((p) => p.catch((x: unknown) => ({ orders: -1, ended: String(x) }))),
    );
  };

  void test("R3-1: other processes submit without a pause, and every stop is in the log at its first call: each of them ends refused", async () => {
    for (const [processes, stops] of [
      [1, 1],
      [1, 1],
      [1, 1],
      [3, 1],
      [3, 3],
    ] as const) {
      const what = `${String(processes)} submitting, ${String(stops)} stopping`;
      const id = run();
      const clock = { now: () => Date.now() };
      const v = venue(clock);
      // The baseline first: only one of them can write it.
      await executor(clock, [v], databaseLog(id, pool));
      const mine = await Promise.all(
        Array.from({ length: stops }, () => executor(clock, [v], databaseLog(id, newPool()))),
      );
      const run1 = { over: false };
      const ends = submitters(id, processes).then((r) => {
        run1.over = true;
        return r;
      });
      // Once they are well under way.
      while (!run1.over && (await count(id)) < 200);
      assert.equal(run1.over, false, what);
      const reports = await Promise.all(mine.map((e) => e.emergencyStop("halt")));
      for (const r of reports)
        assert.ok(
          !r.unconfirmed.includes("log:stop_not_recorded"),
          `${what}: ${r.unconfirmed.join()}`,
        );
      for (const r of await ends) {
        assert.equal(r.ended, "emergency_stop", what);
        assert.ok(r.orders > 0 || processes > 1, what);
      }
      const events = await databaseLog(id, pool).readAll();
      const at = events.findIndex((e) => e.type === "stop");
      assert.equal(events.filter((e) => e.type === "stop").length, 1, what);
      assert.ok(!events.slice(at).some((e) => e.type === "attempt"), what);
    }
  });

  void test("every wait in a write or a read is bounded by the server: half the client's limit, five seconds at most", async () => {
    for (const [limit, bound] of [
      [15_000, "5s"],
      [600, "300ms"],
    ] as const) {
      // Whatever the database or the role has as its default.
      const p = newPool({
        query_timeout: limit,
        options: "-c default_transaction_isolation=serializable",
      });
      const seen: unknown[] = [];
      const levels = new Set<unknown>();
      const log = databaseLog(
        run(),
        withCommit(
          "all",
          async (send, c) => {
            for (const name of [
              "lock_timeout",
              "statement_timeout",
              "idle_in_transaction_session_timeout",
            ])
              seen.push(((await c.query(`SHOW ${name}`)).rows[0] as Record<string, unknown>)[name]);
            const level = await c.query<{ transaction_isolation: string }>(
              "SHOW transaction_isolation",
            );
            levels.add(level.rows[0]?.transaction_isolation);
            return send();
          },
          undefined,
          p,
        ),
      );
      const ticket = {};
      await log.append(stop("x"), 0, ticket);
      await log.wrote(0, ticket);
      await log.readAll();
      await log.appendStop({ type: "stop", reason: "x", at: 1 }, ticket);
      await log.placeOf(ticket);
      assert.deepEqual(seen, Array(15).fill(bound));
      assert.deepEqual([...levels], ["read committed"]);
      // Set for the transaction only: the connection goes back as it was.
      assert.equal(
        (await p.query<{ lock_timeout: string }>("SHOW lock_timeout")).rows[0]?.lock_timeout,
        "0",
      );
    }
  });

  void test("a server that does not answer the first query is given up on after the same wait, not after the whole query_timeout", async () => {
    for (const [limit, wait] of [
      [15_000, 5_000],
      [600, 300],
    ] as const) {
      const p = newPool({ query_timeout: limit });
      const begins: unknown[] = [];
      const watched = Object.create(p, {
        connect: {
          value: async () => {
            const c = await p.connect();
            return {
              query: (q: string | pg.QueryConfig, args?: unknown[]) => {
                if (typeof q === "object") begins.push(q);
                return c.query(q as string, args);
              },
              release: (destroy?: boolean) => {
                c.release(destroy);
              },
            };
          },
        },
      }) as Pool;
      await databaseLog(run(), watched).readAll();
      assert.equal(begins.length, 1);
      assert.equal((begins[0] as { query_timeout?: number }).query_timeout, wait);
    }
  });

  void test("COMMIT answered with ROLLBACK is not taken as written", async () => {
    const id = run();
    const log: ExecLogStore = databaseLog(
      id,
      withCommit(1, () => Promise.resolve({ command: "ROLLBACK" })),
    );
    await assert.rejects(log.append(stop("x"), 0, {}), /rolled back/);
    assert.equal(await count(id), 0);
  });

  void test("the server's connection is cut in the middle of the work: the order is placed once", async () => {
    const app = `cut-${unique()}`;
    const cut = newPool({ max: 2, application_name: app });
    const id = run();
    const clock = manualClock();
    const v = venue(clock);
    const e = await executor(clock, [v], databaseLog(id, cut));
    for (let n = 0; n < 5; n++) {
      const sent = e.submit(intent(`k${String(n)}`)).catch(() => null);
      await pool.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1",
        [app],
      );
      await sent;
      const out = await e.submit(intent(`k${String(n)}`)).catch(() => null);
      if (out === null) await e.submit(intent(`k${String(n)}`));
    }
    await e.reconcile();
    assert.equal(v.truth().orders.length, 5);
    const again = await executor(clock, [v], databaseLog(id, pool));
    assert.deepEqual(again.state(), e.state());
  });
}
