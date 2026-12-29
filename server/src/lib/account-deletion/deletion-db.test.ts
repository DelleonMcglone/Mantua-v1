/**
 * A whole deletion against a real Postgres: two people with a row in every
 * table that can hold one, of whom one leaves. Needs a migrated throwaway
 * database (VENUE_TEST_DATABASE_URL); CI has none, so this is local evidence.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { recordActivity } from "../activity.ts";
import { testWipe } from "../test-wipe.ts";
import { COVERAGE } from "./coverage.ts";
import { readHoldings } from "./holdings.ts";
import type { LinkedAccount } from "./login.ts";
import { exportDeletions, replayDeletions } from "./replay.ts";
import type { Holdings } from "./rules.ts";
import { checkAccount, runDeletions, type DeletionDeps } from "./run.ts";
import { cancel, openRequest, schedule } from "./store.ts";

/** What the finalizer writes for an agent's trade (lib/circle/finalize.ts). */
const TRADE = {
  agentAddress: "0xagent",
  providerEventId: "g1",
  outcomeIndex: 0,
  direction: "buy",
  amountRaw: "5000000",
  expectedOutRaw: "9000000",
  marketId: "0xm",
  circleTxId: "c1",
};
const EMPTY: Holdings = { fundsUsd: 0, openPositions: 0, openJobs: 0 };
const url = process.env["VENUE_TEST_DATABASE_URL"];
const TABLES = Object.keys(COVERAGE).filter((t) => COVERAGE[t] !== "not_personal");
const wipe = testWipe(TABLES, { cascade: true });

void describe(
  "account deletion against Postgres",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url, max: 6 });
    const db: DB = drizzle({ client: pool, schema });
    const q = async <T extends pg.QueryResultRow>(text: string, values: unknown[] = []) =>
      (await pool.query<T>(text, values)).rows;
    let lock: pg.PoolClient | null = null;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
    });
    beforeEach(() => db.execute(wipe));
    after(async () => {
      await db.execute(wipe);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    interface Person {
      id: string;
      privy: string;
      own: string;
      outside: string;
      agent: string;
      email: string;
      secret: string;
    }
    const hex = (n: number) => `0x${n.toString(16).padStart(40, "0")}`;
    const person = (n: number): Person => ({
      id: randomUUID(),
      privy: `did:privy:person${String(n)}`,
      own: hex(n * 16 + 10),
      outside: hex(n * 16 + 11),
      agent: hex(n * 16 + 12),
      email: `person${String(n)}@example.test`,
      secret: `SECRET-${String(n)}`,
    });

    const old = (p: Person) => `${p.own.slice(0, -1)}d`;

    /** Insert one row, filling whatever the table insists on. Parents are not required. */
    async function insert(c: pg.PoolClient, table: string, given: Record<string, unknown>) {
      const cols = await c.query<{ n: string; t: string; len: number | null }>(
        `SELECT column_name n, data_type t, character_maximum_length len FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND is_nullable = 'NO' AND column_default IS NULL`,
        [table],
      );
      const row: Record<string, unknown> = {};
      for (const { n, t, len } of cols.rows)
        row[n] =
          t === "uuid"
            ? randomUUID()
            : t === "jsonb"
              ? "{}"
              : t.startsWith("timestamp") || t === "date"
                ? new Date(Date.now() - 86_400_000)
                : t === "boolean"
                  ? true
                  : /int|numeric/.test(t)
                    ? 1
                    : randomUUID().slice(0, len ?? 36);
      Object.assign(row, given);
      const names = Object.keys(row);
      await c.query(
        `INSERT INTO ${table} (${names.map((x) => `"${x}"`).join(",")}) VALUES (${names.map((_, i) => `$${String(i + 1)}`).join(",")})`,
        Object.values(row),
      );
    }

    /** One row for this person in every covered table. */
    async function seed(p: Person) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SET LOCAL session_replication_role = replica");
        const user = { user_id: p.id };
        const wallet = { wallet_address: p.own };
        const session = randomUUID();
        const [portfolio, strategy] = [randomUUID(), randomUUID()];
        const alert = Number.parseInt(p.own.slice(-6), 16);
        const monthAgo = new Date(Date.now() - 30 * 86_400_000);
        const rows: Record<string, Record<string, unknown>> = {
          users: { id: p.id, privy_user_id: p.privy, primary_address: p.own, email: p.email },
          chat_sessions: { ...user, id: session, title: p.secret },
          agent_wallets: { ...user, address: p.agent, label: p.secret },
          age_attestation_events: { ...user, kind: "declined", source: "user" },
          support_tickets: { ...user, summary: p.secret, transcript: `["${p.secret}"]` },
          circle_executions: {
            ...user,
            wallet_address: p.agent,
            status: "confirmed",
            payload: `{"amount":"5","ipAddress":"203.0.113.9","userAgent":"${p.secret}"}`,
          },
          mantua_audit_log: {
            ...wallet,
            created_at: monthAgo,
            params: `{"message":"${p.secret}"}`,
            reason: p.secret,
            ip_address: "203.0.113.9",
            user_agent: p.secret,
          },
          market_comments: { address: p.outside, body: p.secret, created_at: monthAgo },
          market_fills: { address: p.own },
          daily_wallet_spend: { ...wallet, spend_date: "2026-01-01" },
          waitlist: { email: p.email },
          activity: { ...user, summary: p.secret },
          notifications: { ...user, title: p.secret },
          monitor_alerts: { ...user, id: alert, title: p.secret },
          monitor_alert_deliveries: { alert_id: alert, detail: p.secret },
          chat_messages: { session_id: session, content: p.secret },
          paper_portfolios: { ...user, id: portfolio },
          paper_positions: { portfolio_id: portfolio },
          paper_fills: { portfolio_id: portfolio },
          hedge_strategies: { ...user, id: strategy },
          webhook_events: { payload: `{"walletAddress":"${p.agent}"}` },
          institution_members: { ...user, status: "removed" },
          custody_destinations: { added_by: p.id },
          custody_withdrawals: { requested_by: p.id },
          market_positions: { ...user, ...wallet, side: "yes", entry_price: "0.5" },
          combos: { ...user, ...wallet, status: "closed" },
          portfolio_transactions: { ...user, ...wallet },
          forecasts: user,
        };
        for (const table of TABLES) {
          if (table === "account_deletion_requests") continue;
          await insert(c, table, rows[table] ?? user).catch((e: unknown) => {
            throw new Error(`${table}: ${String(e)}`);
          });
        }
        await insert(c, "mantua_audit_log", {
          action: "strategy_arm",
          params: JSON.stringify({ strategyId: strategy, config: { note: p.secret } }),
          reason: p.secret,
        });
        await insert(c, "mantua_audit_log", {
          action: "strategy_execute",
          tx_hash: "0xdef",
          params: JSON.stringify({ strategyId: strategy, usdcOutRaw: "9", note: p.secret }),
        });
        // A wallet since replaced: only the account's own records name it.
        await insert(c, "circle_executions", {
          ...user,
          wallet_address: old(p),
          status: "confirmed",
          payload: "{}",
        });
        await insert(c, "mantua_audit_log", {
          wallet_address: old(p),
          created_at: monthAgo,
          reason: p.secret,
          ip_address: "203.0.113.9",
        });
        await insert(c, "mantua_audit_log", {
          ...wallet,
          tx_hash: "0xabc",
          created_at: monthAgo,
          // The finalizer's fields, and a chat tool's nested ones.
          params: JSON.stringify({
            ...TRADE,
            description: p.secret,
            args: { stakeUsd: 5, reason: p.secret },
          }),
          ip_address: "203.0.113.9",
        });
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
    }

    const dump = async () => {
      const out: Record<string, string[]> = {};
      for (const t of TABLES)
        out[t] = (await q<{ r: string }>(`SELECT t::text r FROM ${t} t`)).map((x) => x.r).sort();
      return out;
    };
    const holding = (out: Record<string, string[]>, needles: string[]) =>
      Object.entries(out)
        .filter(([, rows]) => rows.some((r) => needles.some((n) => r.includes(n))))
        .map(([t]) => t);

    function world(people: Person[], holdings: Holdings | Error = EMPTY) {
      const logins = new Map<string, LinkedAccount[]>(
        people.map((p) => [
          p.privy,
          [
            { type: "email", address: p.email.toUpperCase() },
            { type: "wallet", address: p.own, connector_type: "embedded" },
            { type: "wallet", address: p.outside, connector_type: "injected" },
          ],
        ]),
      );
      const state = { holdings, removeFails: false, asked: [] as string[][] };
      const deps: DeletionDeps = {
        login: {
          accounts: (id) => Promise.resolve(logins.get(id) ?? null),
          remove: (id) => {
            if (state.removeFails) return Promise.reject(new Error(`cannot remove ${id}`));
            logins.delete(id);
            return Promise.resolve();
          },
        },
        holdings: (_db, wallets) => {
          state.asked.push([...wallets].sort());
          return state.holdings instanceof Error
            ? Promise.reject(state.holdings)
            : Promise.resolve(state.holdings);
        },
        attestations: () => Promise.resolve([]),
      };
      return { deps, logins, state };
    }
    const makeDue = (p: Person) =>
      q(
        "UPDATE account_deletion_requests SET execute_after = now(), checked_at = NULL WHERE user_id = $1",
        [p.id],
      );
    const settle = (p: Person) =>
      q(
        "UPDATE account_deletion_requests SET login_deleted_at = now() - interval '26 hours', checked_at = now() - interval '26 hours' WHERE user_id = $1",
        [p.id],
      );

    void it("removes everything that names or quotes the person, and nothing of anyone else's", async () => {
      const [a, b] = [person(1), person(2)];
      await seed(a);
      await seed(b);
      const untouched = holding(await dump(), [b.id, b.privy, b.own, b.outside, b.agent, b.secret]);
      const bRows = async () =>
        Object.fromEntries(
          Object.entries(await dump()).map(([t, rows]) => [
            t,
            rows.filter((r) =>
              [b.id, b.privy, b.own, b.outside, b.agent, b.secret, b.email].some((n) =>
                r.includes(n),
              ),
            ),
          ]),
        );
      const beforeB = await bRows();
      const ledger = `SELECT market_id, tokens_raw, usdc_raw, tx_hash FROM market_fills ORDER BY tx_hash`;
      const fills = await q(ledger);
      assert.ok(untouched.length > 20);

      const { deps, logins, state } = world([a, b]);
      await schedule(db, a.id);
      assert.deepEqual(await runDeletions(db, deps), {
        waiting: 0,
        login_deleted: 0,
        erased: 0,
        cancelled: 0,
        failed: 0,
      });
      await makeDue(a);
      assert.equal((await runDeletions(db, deps)).login_deleted, 1);
      assert.deepEqual(state.asked, [[a.own, a.agent].sort()]);
      assert.deepEqual([...logins.keys()], [b.privy]);
      // The login has gone; the records wait until its last token is dead.
      assert.equal((await runDeletions(db, deps)).erased, 0);
      await settle(a);
      assert.equal((await runDeletions(db, deps)).erased, 1);

      const left = await dump();
      assert.deepEqual(holding(left, [a.privy, a.email, a.secret, a.email.toUpperCase()]), []);
      const has = holding(left, [a.id, a.own, a.outside, a.agent]);
      for (const table of TABLES) {
        if (COVERAGE[table] === "delete") assert.ok(!has.includes(table), `${table} is deleted`);
        if (COVERAGE[table] === "keep") assert.ok(has.includes(table), `${table} is kept`);
      }
      for (const table of ["mantua_audit_log", "circle_executions"])
        for (const row of left[table] ?? [])
          assert.ok(
            !row.includes("203.0.113.9") ||
              row.includes(b.own) ||
              row.includes(b.agent) ||
              row.includes(old(b)),
            table,
          );
      assert.deepEqual(
        await q(
          "SELECT params, ip_address, user_agent FROM mantua_audit_log WHERE wallet_address = $1 ORDER BY tx_hash",
          [a.own],
        ),
        [
          { params: { ...TRADE, stakeUsd: 5 }, ip_address: null, user_agent: null },
          { params: {}, ip_address: null, user_agent: null },
        ],
      );
      assert.deepEqual(
        await q(
          "SELECT payload FROM circle_executions WHERE user_id = $1 ORDER BY length(payload::text) DESC",
          [a.id],
        ),
        [{ payload: { amount: "5" } }, { payload: {} }],
      );
      assert.deepEqual(
        await q<{ p: { usdcOutRaw?: string } }>(
          "SELECT params - 'strategyId' p FROM mantua_audit_log WHERE tx_hash = '0xdef' AND NOT params ? 'note'",
        ),
        [{ p: { usdcOutRaw: "9" } }],
      );
      assert.deepEqual(await q(ledger), fills);
      assert.deepEqual(await bRows(), beforeB);
      const [request] = await q(
        "SELECT status, privy_user_id, wallets FROM account_deletion_requests",
      );
      assert.deepEqual(request, { status: "done", privy_user_id: null, wallets: null });
    });

    void it("waits while money is in the wallets or they cannot be read, and says why", async () => {
      const a = person(1);
      await seed(a);
      const { deps, logins, state } = world([a], { fundsUsd: 12, openPositions: 1, openJobs: 0 });
      await schedule(db, a.id);
      for (const [holdings, blockers] of [
        [{ fundsUsd: 12, openPositions: 1, openJobs: 0 }, ["funds", "positions"]],
        [new Error("rpc down"), ["unreadable"]],
      ] as const) {
        state.holdings = holdings;
        await makeDue(a);
        assert.equal((await runDeletions(db, deps)).waiting, 1);
        assert.deepEqual((await openRequest(db, a.id))?.blockers, blockers);
        assert.equal(logins.size, 1);
      }
      // Not hammered: the same request is left alone for an hour.
      assert.equal((await runDeletions(db, deps)).waiting, 0);
      state.holdings = { ...EMPTY, fundsUsd: 0.05 };
      await makeDue(a);
      assert.equal((await runDeletions(db, deps)).login_deleted, 1);
    });

    void it("can be cancelled until it starts, and not after", async () => {
      const a = person(1);
      await seed(a);
      const { deps } = world([a]);
      const first = await schedule(db, a.id);
      assert.equal((await schedule(db, a.id)).id, first.id);
      assert.equal(await cancel(db, a.id), true);
      assert.equal(await cancel(db, a.id), false);
      assert.equal(await openRequest(db, a.id), null);
      await schedule(db, a.id);
      await makeDue(a);
      await runDeletions(db, deps);
      assert.equal(await cancel(db, a.id), false);
      assert.equal((await openRequest(db, a.id))?.status, "running");
    });

    void it("picks up where a failed run stopped, and keeps no name in the error", async () => {
      const a = person(1);
      await seed(a);
      const { deps, logins, state } = world([a]);
      await schedule(db, a.id);
      await makeDue(a);
      state.removeFails = true;
      assert.equal((await runDeletions(db, deps)).failed, 1);
      const stuck = await openRequest(db, a.id);
      assert.deepEqual(
        [stuck?.status, stuck?.attempts, stuck?.lastError, stuck?.loginDeletedAt],
        ["running", 1, "Error", null],
      );
      state.removeFails = false;
      assert.equal((await runDeletions(db, deps)).login_deleted, 0, "another pass may be on it");
      await makeDue(a);
      assert.equal((await runDeletions(db, deps)).login_deleted, 1);
      assert.equal(logins.size, 0);
    });

    void it("checks the wallets again before retrying, and goes back to waiting if money arrived", async () => {
      const a = person(1);
      await seed(a);
      const { deps, logins, state } = world([a]);
      await schedule(db, a.id);
      await makeDue(a);
      state.removeFails = true;
      await runDeletions(db, deps);
      state.removeFails = false;
      assert.equal((await runDeletions(db, deps)).login_deleted, 0, "another pass may be on it");
      await makeDue(a);
      state.holdings = { ...EMPTY, fundsUsd: 1000 };
      assert.equal((await runDeletions(db, deps)).waiting, 1);
      assert.equal(logins.size, 1, "the login still opens the wallet");
      const back = await openRequest(db, a.id);
      assert.deepEqual(
        [back?.status, back?.blockers, back?.wallets],
        ["scheduled", ["funds"], null],
      );
      assert.equal(await cancel(db, a.id), true);
    });

    void it("finishes when the login went but the run died before noting it", async () => {
      const a = person(1);
      await seed(a);
      const { deps, logins } = world([a]);
      await schedule(db, a.id);
      await makeDue(a);
      await runDeletions(db, deps);
      await q(
        "UPDATE account_deletion_requests SET login_deleted_at = NULL, checked_at = now() - interval '3 hours'",
      );
      assert.equal(logins.size, 0);
      assert.equal((await runDeletions(db, deps)).login_deleted, 1);
      const [row] = await q<{ hours: number }>(
        "SELECT round(extract(epoch FROM now() - login_deleted_at) / 3600)::int hours FROM account_deletion_requests",
      );
      assert.equal(row.hours, 3, "a later sign-up with the same wallet is not swept in");
    });

    void it("lets one of two overlapping passes act, and never strands a deleted login", async () => {
      const a = person(1);
      await seed(a);
      const { deps, state } = world([a]);
      await schedule(db, a.id);
      await makeDue(a);
      // Pass A stalls inside Privy; pass B starts, and would find money.
      let go = () => {};
      const stalled = new Promise<void>((resolve) => (go = resolve));
      const { remove } = deps.login;
      let reached = () => {};
      const inside = new Promise<void>((resolve) => (reached = resolve));
      deps.login.remove = async (id) => {
        reached();
        await stalled;
        await remove(id);
      };
      const first = runDeletions(db, deps);
      await inside;
      state.holdings = { ...EMPTY, fundsUsd: 50 };
      const second = await runDeletions(db, deps);
      assert.deepEqual(second, {
        waiting: 0,
        login_deleted: 0,
        erased: 0,
        cancelled: 0,
        failed: 0,
      });
      go();
      assert.equal((await first).login_deleted, 1);
      const row = await openRequest(db, a.id);
      assert.equal(row?.status, "running");
      assert.ok(row.loginDeletedAt && row.wallets);
      await settle(a);
      assert.equal((await runDeletions(db, deps)).erased, 1);
      assert.equal(await openRequest(db, a.id), null);
    });

    async function eraseNow(p: Person, deps: DeletionDeps) {
      await schedule(db, p.id);
      await makeDue(p);
      await runDeletions(db, deps);
      await settle(p);
      assert.equal((await runDeletions(db, deps)).erased, 1);
    }

    void it("writes an erased account no new activity, notification or alert", async () => {
      const [a, b] = [person(1), person(2)];
      await seed(a);
      await seed(b);
      await eraseNow(a, world([a, b]).deps);
      const settled = (p: Person) =>
        recordActivity(db, {
          kind: "settlement",
          actor: "system",
          userId: p.id,
          walletAddress: p.own,
          marketId: "0xm",
        });
      assert.equal(await settled(a), null);
      assert.notEqual(await settled(b), null);
      const c = await pool.connect();
      for (const p of [a, b]) {
        const alert = { user_id: p.id };
        await insert(c, "notifications", { ...alert, title: "after" });
        await insert(c, "monitor_alerts", { ...alert, id: 9_000_000 + Number(p === b) });
      }
      c.release();
      for (const table of ["notifications", "monitor_alerts"])
        assert.notDeepEqual(
          await q(`SELECT 1 FROM ${table} WHERE user_id = $1`, [b.id]),
          [],
          table,
        );
      for (const table of ["activity", "notifications", "monitor_alerts"])
        assert.deepEqual(await q(`SELECT 1 FROM ${table} WHERE user_id = $1`, [a.id]), [], table);
    });

    void it("leaves what another live account did with a wallet both have linked", async () => {
      const [a, b] = [person(1), person(2)];
      await seed(a);
      await seed(b);
      await q(
        "UPDATE users SET primary_address = $1, created_at = now() - interval '10 days' WHERE id = $2",
        [a.outside, b.id],
      );
      await q("DELETE FROM market_comments");
      for (const [body, days] of [
        ["from a", 20],
        ["from b", 5],
      ] as const)
        await q(
          "INSERT INTO market_comments (provider_event_id, address, body, created_at) VALUES ('g', $1, $2, now() - make_interval(days => $3))",
          [a.outside, body, days],
        );
      await eraseNow(a, world([a, b]).deps);
      assert.deepEqual(await q("SELECT body FROM market_comments"), [{ body: "from b" }]);
    });

    void it("stops for an old network's wallet and for one an institution controls", async () => {
      const [a, b] = [person(1), person(2)];
      await seed(a);
      await seed(b);
      const { deps } = world([a, b]);
      assert.deepEqual((await checkAccount(db, a.id, deps)).blockers, []);
      await q("UPDATE agent_wallets SET blockchain = 'BASE' WHERE user_id = $1", [a.id]);
      assert.deepEqual((await checkAccount(db, a.id, deps)).blockers, ["old_wallet"]);
      const c = await pool.connect();
      const inst = randomUUID();
      await c.query("SET session_replication_role = replica");
      await insert(c, "institutions", { id: inst, circle_wallet_set_id: "set-1" });
      await c.query("UPDATE institution_members SET institution_id = $1 WHERE user_id = $2", [
        inst,
        b.id,
      ]);
      await c.query("UPDATE agent_wallets SET wallet_set_id = 'set-1' WHERE user_id = $1", [b.id]);
      await c.query("SET session_replication_role = origin");
      c.release();
      assert.deepEqual((await checkAccount(db, b.id, deps)).blockers, ["institution"]);
      await q("DELETE FROM institutions WHERE id = $1", [inst]).catch(() => undefined);
    });

    void it("leaves the rows of a new account made with the same outside wallet", async () => {
      const a = person(1);
      await seed(a);
      const { deps } = world([a]);
      await schedule(db, a.id);
      await makeDue(a);
      await runDeletions(db, deps);
      await settle(a);
      await q(
        "INSERT INTO market_comments (provider_event_id, address, body) VALUES ('g', $1, 'back again')",
        [a.outside],
      );
      await runDeletions(db, deps);
      assert.deepEqual(await q("SELECT body FROM market_comments"), [{ body: "back again" }]);
    });

    void it("undoes everything when one table fails", async () => {
      const a = person(1);
      await seed(a);
      const { deps } = world([a]);
      await schedule(db, a.id);
      await makeDue(a);
      await runDeletions(db, deps);
      await settle(a);
      const before = await dump();
      await q(
        `CREATE FUNCTION test_refuse() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'no'; END $$ LANGUAGE plpgsql`,
      );
      await q(
        `CREATE TRIGGER test_refuse BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION test_refuse()`,
      );
      try {
        assert.equal((await runDeletions(db, deps)).failed, 1);
      } finally {
        await q("DROP FUNCTION test_refuse() CASCADE");
      }
      const { account_deletion_requests: _was, ...wasRows } = before;
      const { account_deletion_requests: _is, ...isRows } = await dump();
      assert.deepEqual(isRows, wasRows);
    });

    void it("keeps the guards on alerts, ledger records and fills", async () => {
      const [a, b] = [person(1), person(2)];
      await seed(a);
      await seed(b);
      for (const t of ["monitor_alerts", "event_alert_settings", "market_fills", "forecasts"])
        await assert.rejects(q(`DELETE FROM ${t}`), t);
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT set_config('mantua.erasing_user', $1, true)", [a.id]);
        await c.query("SAVEPOINT s");
        await assert.rejects(c.query("DELETE FROM monitor_alerts WHERE user_id = $1", [b.id]));
        await c.query("ROLLBACK TO s");
        await assert.rejects(
          c.query("UPDATE monitor_alerts SET title = 'x' WHERE user_id = $1", [a.id]),
        );
        await c.query("ROLLBACK TO s");
        await assert.rejects(c.query("DELETE FROM market_fills"));
      } finally {
        await c.query("ROLLBACK");
        c.release();
      }
    });

    void it("repeats the deletion on a restored backup", async () => {
      const [a, b] = [person(1), person(2)];
      await seed(a);
      const { deps } = world([a]);
      await schedule(db, a.id);
      await makeDue(a);
      await runDeletions(db, deps);
      await settle(a);
      await runDeletions(db, deps);
      const list = await exportDeletions(db);
      assert.ok(!JSON.stringify(list).includes(a.own));
      await db.execute(wipe);
      await seed(a);
      await seed(b);
      const none = { erased: 0, skipped: 0, failed: [] };
      assert.deepEqual(await replayDeletions(db, list), { ...none, erased: 1 });
      assert.deepEqual(await replayDeletions(db, list), { ...none, skipped: 1 });
      const out = await dump();
      assert.deepEqual(holding(out, [a.privy]), []);
      assert.deepEqual(holding(out, [a.secret]), ["market_comments"]); // see the runbook
      assert.ok(holding(out, [b.secret]).length > 5);
    });

    void it("counts what the wallets hold on the chain, with no trade on file, and never reads a failure as empty", async () => {
      const wallet = hex(77);
      const token = (n: number) => hex(500 + n);
      const [live, liveNo, lost, lostNo, voided, voidNo, gone, goneNo, combo, dead] = Array.from(
        { length: 10 },
        (_, i) => token(i),
      ) as [string, string, string, string, string, string, string, string, string, string];
      const c = await pool.connect();
      await c.query("SET session_replication_role = replica");
      const ids = ["t-live", "t-lost", "t-void", "t-gone"];
      const clean = async () => {
        await c.query("DELETE FROM resolutions WHERE market_id = ANY($1)", [ids]);
        await c.query("DELETE FROM markets WHERE market_id = ANY($1)", [ids]);
      };
      await clean();
      for (const [id, state, yes, no] of [
        ["t-live", "OPEN", live, liveNo],
        ["t-lost", "RESOLVED", lost, lostNo],
        ["t-void", "INVALID", voided, voidNo],
        ["t-gone", "OPEN", gone, goneNo],
      ] as const)
        await insert(c, "markets", { market_id: id, state, yes_token: yes, no_token: no });
      await insert(c, "resolutions", { market_id: "t-lost", winning_outcome_index: 1 });
      for (const [status, yes] of [
        ["open", combo],
        ["dead", dead],
        ["closed", dead], // someone else sold theirs before it lost
      ] as const)
        await insert(c, "combos", { wallet_address: hex(1), status, yes_token: yes });
      await insert(c, "mantua_audit_log", {
        action: "agent_commerce",
        wallet_address: wallet,
        params: '{"event":"fund_job","jobId":"7"}',
      });
      await c.query("SET session_replication_role = origin");
      const read = (balances: Record<string, bigint | Error>, job = "completed") =>
        readHoldings(db, [wallet], {
          balanceOf: (address, owner) => {
            const v = owner === wallet ? (balances[address.toLowerCase()] ?? 0n) : 0n;
            return v instanceof Error ? Promise.reject(v) : Promise.resolve(v);
          },
          hasCode: (address) => Promise.resolve(address !== gone && address !== goneNo),
          jobStatus: () => Promise.resolve(job),
        });
      try {
        assert.deepEqual(await read({}), EMPTY);
        const no = new Error("no contract");
        for (const [held, count] of [
          [{ [live]: 5n }, 1],
          [{ [liveNo]: 5n }, 1],
          [{ [lost]: 5n }, 0], // the losing side
          [{ [lostNo]: 5n }, 1],
          [{ [voided]: 5n, [voidNo]: 5n }, 2],
          [{ [gone]: no, [goneNo]: no }, 0], // an earlier deployment
          [{ [combo]: 5n }, 1],
          [{ [dead]: 5n }, 0],
        ] as const)
          assert.equal((await read(held)).openPositions, count, Object.keys(held).join());
        for (const job of ["funded", "expired"])
          assert.equal((await read({}, job)).openJobs, 1, job);
        await assert.rejects(read({ [live]: new Error("rpc") }));
      } finally {
        await c.query("SET session_replication_role = replica");
        await clean();
        await c.query("SET session_replication_role = origin");
        c.release();
      }
    });
  },
);
