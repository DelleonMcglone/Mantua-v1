/**
 * Plan B3, test-only: what the database tests of simulated routing share.
 * The operator's own routes on a real Postgres (only when
 * VENUE_TEST_DATABASE_URL is set, under the lock the other database tests
 * share), one paper account, a recorded book, and a frozen clock: a preview
 * lives a minute. Never imported by production code.
 */

import assert from "node:assert/strict";
import { mock } from "node:test";
import type { Server } from "node:http";
import { desc, eq } from "drizzle-orm";
import express from "express";
import type pgTypes from "pg";
import type { ExecEvent } from "../external-exec-sim/index.ts";
import type { RoutingRun } from "./routing-view.ts";
import type { Preview } from "./types.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
/** Why the tests are skipped, or false. */
export const SKIP = !url && "VENUE_TEST_DATABASE_URL not set";
const KEY = "ops-key-for-simulated-routing-0123456789abcd";
process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] = url ?? "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";
process.env["MANTUA_OPS_KEY"] = KEY;

const { env } = await import("../../env.ts");
const { db } = await import("../../db/client.ts");
const schema = await import("../../db/schema/index.ts");
const { consensusProbabilities } = await import("../../db/schema/odds-snapshots.ts");
const { venueBookSnapshots } = await import("../../db/schema/venue-data-books.ts");
const { venueContracts } = await import("../../db/schema/venue-data-contracts.ts");
const { jobLeases } = await import("../../db/schema/job-leases.ts");
const { opsPreviewRouter } = await import("../../routes/ops-preview.ts");
const { databaseLog } = await import("../external-exec-sim/order-log-db.ts");
const { accountsOf, appendEvents } = await import("../ledger/store.ts");
const { fillEvents } = await import("../paper-trading/ledger-events.ts");
const { vaultFrom } = await import("../ledger/vault.ts");
const { createPaperAccount } = await import("../paper-trading/accounts.ts");
const { book, CID, heartbeat, seedContract, status, WIPE } =
  await import("../paper-trading/paper-db-fake.ts");
const { micro } = await import("../pnl/dec.ts");
const { testWipe } = await import("../test-wipe.ts");
const { ordersOf } = await import("../paper-trading/orders-read.ts");
const { appendTransitions } = await import("../paper-trading/store.ts");
const { TURN } = await import("./routing.ts");
const { routingAccount } = await import("./routing-account.ts");
const { getPreview, insertDecision, insertPreview } = await import("./store.ts");

const pg = (await import("pg")).default;
export const vault = vaultFrom(Buffer.alloc(32, 43).toString("base64"));
export const HOUR = 3_600_000;
/** Ahead of the real clock, by which the database records when an order was sent. */
export const T = Date.parse("2096-11-29T15:00:00Z");
const KICKOFF = T + 48 * HOUR;
const GAME = "2026_12_MIA_BUF";
/** A second contract, on another game. */
export const CID2 = `999${CID.slice(3)}`;
const GAME2 = "2026_12_NYJ_NE";
export const ACCOUNT = "paper-b3";

/**
 * The helpers, and the hooks that set up and clear the database around the tests of one file.
 * @param switches the switches that `on` turns on: only a test names one
 */
export function routingBench(switches: readonly string[]) {
  const pool = new pg.Pool({ connectionString: url });
  let lock: pgTypes.PoolClient | null = null;
  let server: Server | null = null;
  let base = "";
  const clock = { now: T };
  const set = (k: string, v: "operator" | undefined) => {
    (env as Record<string, unknown>)[k] = v;
  };
  const on = () => {
    for (const k of switches) set(k, "operator");
  };
  const freeze = (at: number) => {
    clock.now = at;
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: at });
  };
  // The alerts before their deliveries, as their writer takes them: a line may still be being written.
  const wipeRuns = () =>
    db.execute(testWipe(["simulated_order_events", "monitor_alerts", "monitor_alert_deliveries"]));
  const clean = async () => {
    await db.execute(WIPE);
    await wipeRuns();
    await db.delete(jobLeases).where(eq(jobLeases.name, TURN.name));
    for (const g of [GAME, GAME2]) {
      await db.delete(consensusProbabilities).where(eq(consensusProbabilities.canonicalGameId, g));
      await db.delete(schema.canonicalGames).where(eq(schema.canonicalGames.gameId, g));
    }
  };
  /** A clean slate with one paper account of 10,000 dollars and a current book. */
  const seed = async (asks: [string, string][] = [["0.50", "2000"]]) => {
    freeze(clock.now + HOUR);
    await clean();
    await seedContract(db, clock.now - 24 * HOUR);
    // The table's default is the real clock, which is not the test's.
    await db.update(venueContracts).set({ firstSeenAt: new Date(clock.now - 24 * HOUR) });
    await db.insert(schema.canonicalGames).values({
      gameId: GAME,
      season: 2026,
      week: 12,
      seasonType: "REG",
      homeTeamKey: "nfl:BUF",
      awayTeamKey: "nfl:MIA",
      kickoffAt: new Date(KICKOFF),
      neutralSite: false,
    });
    await db.insert(consensusProbabilities).values({
      canonicalGameId: GAME,
      asOf: new Date(clock.now - HOUR),
      kickoffAt: new Date(KICKOFF),
      provider: "the-odds-api",
      aggregateMethod: "median",
      noVigMethod: "proportional",
      homeProb: "0.6",
      awayProb: "0.4",
      bookCount: 9,
      books: [],
    });
    await status(db, clock.now - 1000, "open");
    await book(db, clock.now - 1000, [["0.49", "2000"]], asks);
    await heartbeat(db, clock.now - 1000);
    await createPaperAccount(db, vault, {
      id: ACCOUNT,
      mode: "live_paper",
      strategy: "A",
      capital: micro("10000"),
      venue: "polymarket",
      at: clock.now - 5000,
    });
  };
  /** The first contract's stored rows once more, for another contract on another game. */
  const seedSecond = async () => {
    const copy = (table: string, where: string, over: string) =>
      pool.query(
        `INSERT INTO ${table} SELECT (r).* FROM (SELECT jsonb_populate_record(g, ${over}) AS r FROM ${table} g WHERE ${where}) q`,
      );
    const swap = (col: string) =>
      [
        [GAME, GAME2],
        ["nfl:BUF", "nfl:NE"],
        ["nfl:MIA", "nfl:NYJ"],
        [CID, CID2],
      ].reduce((a, [from, to]) => `replace(${a}, '${from}', '${to}')`, `${col}::text`);
    // Everything in a row that names the contract, its game or its teams; and a key of its own.
    const all = (key: string) => `${swap("to_jsonb(g)")}::jsonb || ${key}`;
    const serial = `jsonb_build_object('id', g.id + 100000)`;
    await copy("canonical_games", `game_id = '${GAME}'`, all("'{}'"));
    await copy(
      "consensus_probabilities",
      `canonical_game_id = '${GAME}'`,
      all("jsonb_build_object('id', gen_random_uuid())"),
    );
    const mine = `contract_id = '${CID}'`;
    await copy("venue_contracts", mine, all(`'{"market_id":"m2","event_id":"e2"}'`));
    await copy("venue_contract_mappings", mine, all("'{}'"));
    await copy("contract_spec_versions", mine, all(serial));
    await copy("venue_contract_status", mine, all(serial));
    await copy("venue_book_snapshots", mine, all(serial));
  };
  /** A change that the tables refuse: what a fault outside the app could leave. */
  const force = async (table: string, query: string) => {
    await pool.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
    try {
      await pool.query(query);
    } finally {
      await pool.query(`ALTER TABLE ${table} ENABLE TRIGGER USER`);
    }
  };
  const call = async (path: string, body?: unknown, key = KEY) => {
    const r = await fetch(`${base}/api/ops/preview${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await r.text();
    return {
      status: r.status,
      text,
      body: (text.startsWith("{") ? JSON.parse(text) : {}) as Record<string, unknown>,
    };
  };
  const create = async (over: Record<string, unknown> = {}): Promise<Preview> => {
    const r = await call("", {
      contractId: CID,
      accountId: ACCOUNT,
      kind: "limit",
      limitPrice: 0.5,
      size: 10,
      ...over,
    });
    assert.equal(r.status, 201, r.text);
    return r.body as unknown as Preview;
  };
  const decide = (p: Preview, decision: "confirmed" | "abandoned" | "blocked" = "confirmed") =>
    insertDecision(db, {
      previewId: p.id,
      at: clock.now,
      decision,
      size: p.input.size,
      limitPrice: p.input.limitPrice,
      acknowledgements: {},
      reason: "test",
    });
  /** A preview with its confirmation recorded and no paper order. */
  const confirmed = async (over: Record<string, unknown> = {}) => {
    const p = await create(over);
    await decide(p);
    return p;
  };
  let made: Awaited<ReturnType<typeof getPreview>> = null;
  let copies = 0;
  /**
   * The same without the seconds of computing a preview takes: the first one
   * made, stored again under its own id with the time, the latest book and
   * what is given here. Nothing that routing reads is left as it was.
   */
  const stored = async (over: Partial<Preview["input"]> = {}): Promise<Preview> => {
    made ??= await getPreview(db, (await create()).id);
    assert.ok(made);
    const contractId = over.contractId ?? CID;
    const t = venueBookSnapshots;
    const b = (
      await db.select().from(t).where(eq(t.contractId, contractId)).orderBy(desc(t.id)).limit(1)
    ).at(0);
    const { preview, sources } = made;
    const ids = {
      ...sources.ids,
      bookSnapshotId: b?.id ?? null,
      bookReceivedAt: b?.receivedAt.getTime() ?? null,
    };
    const p: Preview = {
      ...preview,
      id: `pv-copy-${String((copies += 1))}`,
      createdAt: clock.now,
      expiresAt: clock.now + (preview.expiresAt - preview.createdAt),
      input: { ...preview.input, contractId, size: 10, limitPrice: 0.5, ...over },
      sourceIds: ids,
    };
    await insertPreview(db, p, { ...sources, asOf: clock.now, ids });
    await decide(p);
    return p;
  };
  const ran = async (id: string): Promise<RoutingRun> => {
    const r = await call(`/${id}/routing`, {});
    assert.equal(r.status, 200, r.text);
    return r.body["run"] as RoutingRun;
  };
  const refused = async (id: string, why: RegExp, code = 409) => {
    const r = await call(`/${id}/routing`, {});
    assert.equal(r.status, code, r.text);
    assert.match(String(r.body["error"]), why);
    assert.deepEqual(await log(id), [], "nothing is logged for a refusal");
  };
  const log = (id: string): Promise<readonly ExecEvent[]> => databaseLog(`routing:${id}`).readAll();
  const of = (events: readonly ExecEvent[], type: ExecEvent["type"]) =>
    events.filter((e) => e.type === type).length;
  const rows = async (...tables: string[]) =>
    Object.fromEntries(
      await Promise.all(
        tables.map(async (t) => {
          const r = await pool.query<{ n: number; h: string | null }>(
            `SELECT count(*)::int AS n, md5(string_agg(x::text, '|' ORDER BY x::text)) AS h FROM ${t} x`,
          );
          return [t, r.rows[0]] as const;
        }),
      ),
    );

  /** What a new run would be decided against, on the bench's account or another. */
  const account = async (id = ACCOUNT) => {
    const a = await routingAccount(db, "pv-new", id, GAME, FEES, clock.now);
    assert.ok(a.ok, a.ok ? "" : a.reason);
    return a;
  };
  const FEES = {
    formula: "shares_x_rate_x_p_x_1_minus_p",
    takerRate: 0.05,
    exponent: 1,
    takerOnly: true,
    makerRate: 0,
    roundDecimals: 5,
    minFeeUsd: 0.00001,
  };
  const placed = async (over: Record<string, unknown>) => {
    const p = await create(over);
    const c = await call(`/${p.id}/confirm`, { ...p.confirm, acknowledgePass: true });
    assert.equal(c.body["status"], "placed", c.text);
    return { p, orderId: String(c.body["orderId"]) };
  };
  /** What the paper engine writes first when an order fills, before its ledger events. */
  const fillState = async (
    orderId: string,
    to = "filled",
    contracts?: string,
    on: typeof db = db,
  ) => {
    const o = (await ordersOf(on, "live_paper", [Number(orderId)])).at(0)?.order;
    assert.ok(o);
    await appendTransitions(on, [
      {
        orderId,
        at: clock.now,
        from: o.state,
        to,
        state: to,
        filled: contracts === undefined ? o.quantity : micro(contracts),
        reason: "test",
      } as never,
    ]);
  };
  /** What the engine writes last: the fill's ledger events. */
  const post = async (orderId: string, on: typeof db = db) => {
    const order = (await ordersOf(on, "live_paper", [Number(orderId)])).at(0)?.order;
    const account = (await accountsOf(on, "paper")).find((a) => a.id === ACCOUNT);
    assert.ok(order && account);
    const fill = {
      orderId,
      accountId: ACCOUNT,
      contractId: CID,
      side: "buy",
      quantity: order.quantity,
      price: micro("0.5"),
      fee: micro("0"),
      at: clock.now,
      liquidity: "taker",
      rule: "book_walk",
    } as never;
    await appendEvents(on, vault, fillEvents(account, order, fill, 1));
  };
  const heldOf = (a: Awaited<ReturnType<typeof account>>) =>
    a.exposure.positions.reduce((n, p) => n + p.contracts, 0);

  const start = async () => {
    lock = await pool.connect();
    await lock.query("select pg_advisory_lock(12012)");
    const app = express();
    app.use(express.json());
    app.use(opsPreviewRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        resolve();
      });
    });
    const a = server?.address();
    base = `http://127.0.0.1:${String(typeof a === "object" && a ? a.port : 0)}`;
    await seed();
  };
  const stop = async () => {
    for (const k of switches) set(k, undefined);
    mock.timers.reset();
    server?.close();
    await clean();
    await lock?.query("select pg_advisory_unlock(12012)");
    lock?.release();
    await pool.end();
    await (db as unknown as { $client: pgTypes.Pool }).$client.end();
  };
  return {
    start,
    stop,
    pool,
    set,
    on,
    freeze,
    wipeRuns,
    seed,
    seedSecond,
    force,
    call,
    create,
    decide,
    confirmed,
    stored,
    ran,
    refused,
    log,
    of,
    rows,
    clock,
    account,
    placed,
    fillState,
    post,
    heldOf,
  };
}
