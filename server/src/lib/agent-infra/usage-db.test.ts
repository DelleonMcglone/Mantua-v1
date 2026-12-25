/**
 * Model usage records against a real Postgres: the guards and constraints
 * of the migration, idempotent writes, totals, prices and alerts. Needs a
 * migrated throwaway database (VENUE_TEST_DATABASE_URL); CI has none, so
 * this file is local evidence and is skipped there.
 */

import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { behindAlertedSince } from "../events/log-read.ts";
import { operatorView } from "../events/view-read.ts";
import { testWipe } from "../test-wipe.ts";
import { checkModelBudget, type ModelBudget } from "./budget-alert.ts";
import { createGatedModel } from "./gated-model.ts";
import { priceBook } from "./model-prices.ts";
import {
  FULL_COST,
  FULL_USAGE,
  MODEL,
  namesAPerson,
  NOON,
  PLANTED,
  reply,
  request,
  throwing,
  told,
} from "./usage-fake.ts";
import { USAGE_SURFACES, type UsageRow } from "./usage-record.ts";
import type { UsageLogLine, UsageRecorderOptions } from "./usage-recorder.ts";
import {
  alertRecordsLost,
  databaseUsageRecorder,
  saveUsage,
  usageByDay,
  usageTotal,
} from "./usage-store.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const DAY = 86_400_000;
const MIDNIGHT = Date.parse("2026-12-24T00:00:00Z");
const TODAY = { fromMs: MIDNIGHT, toMs: MIDNIGHT + DAY };

void describe(
  "model usage records against Postgres (A9)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const wipe = () =>
      db.execute(testWipe(["model_usage", "monitor_alerts", "monitor_alert_deliveries"]));
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
    });
    beforeEach(wipe);
    after(async () => {
      await wipe();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    const row = (over: Partial<UsageRow> = {}): UsageRow => ({
      callId: randomUUID(),
      requestId: randomUUID(),
      calledAt: new Date(NOON),
      surface: "ops_assistant",
      provider: "primary",
      model: MODEL,
      outcome: "ok",
      failureKind: null,
      usageStatus: "reported",
      ...FULL_USAGE,
      priceVersion: "anthropic-2026-12-24",
      costUsd: FULL_COST,
      ...over,
    });
    const recorder = (logs: UsageLogLine[], over: Partial<UsageRecorderOptions> = {}, on = db) =>
      databaseUsageRecorder(on, {
        surface: "eval",
        log: (l) => logs.push(l),
        now: () => NOON,
        ...over,
      });
    const count = async (): Promise<number> => (await db.select().from(schema.modelUsage)).length;
    const alerts = () => db.select().from(schema.monitorAlerts).orderBy(schema.monitorAlerts.id);

    it("refuses UPDATE, DELETE and TRUNCATE, and the migration can run again", async () => {
      await saveUsage(db, row());
      const refused = async () => {
        for (const statement of [
          "update model_usage set cost_usd = 0",
          "delete from model_usage",
          "truncate model_usage",
          "truncate model_usage cascade",
        ])
          await assert.rejects(
            pool.query(statement),
            // 23001 = restrict_violation, as migration 0091 raises.
            (e: Error & { code?: string }) => /append-only/.test(e.message) && e.code === "23001",
            statement,
          );
      };
      await refused();
      // Found by name, so a renumbered migration is still the one tested.
      const dir = new URL("../../../drizzle/migrations/", import.meta.url);
      const file = readdirSync(dir).filter((f) => f.endsWith("_model_usage.sql"));
      assert.equal(file.length, 1);
      await pool.query(readFileSync(new URL(file[0] ?? "", dir), "utf8"));
      await refused();
      assert.equal(await count(), 1);
      const triggers = await pool.query<{ t: string }>(
        "select tgname || ':' || tgenabled::text as t from pg_trigger where tgrelid = 'model_usage'::regclass and not tgisinternal order by tgname",
      );
      assert.deepEqual(
        triggers.rows.map((r) => r.t),
        ["model_usage_no_change:O", "model_usage_no_truncate:O"],
      );
    });

    it("indexes the time of the call, which every total is read by", async () => {
      const found = await pool.query<{ d: string }>(
        "select indexdef as d from pg_indexes where tablename = 'model_usage' and indexname = 'model_usage_called_at_idx'",
      );
      assert.match(found.rows[0]?.d ?? "", /\(called_at\)$/);
    });

    it("bounds every token count and the time of the call", async () => {
      const code = (e: Error & { cause?: { code?: string } }) => e.cause?.code === "23514";
      for (const key of Object.keys(FULL_USAGE)) {
        await saveUsage(db, row({ [key]: 0 }));
        await saveUsage(db, row({ [key]: 1_000_000_000 }));
        await assert.rejects(saveUsage(db, row({ [key]: -1 })), code, key);
        await assert.rejects(saveUsage(db, row({ [key]: 1_000_000_001 })), code, key);
      }
      for (const at of ["infinity", "-infinity"])
        await assert.rejects(
          pool.query(
            "insert into model_usage (call_id, request_id, called_at, surface, provider, outcome, usage_status) values (gen_random_uuid(), gen_random_uuid(), $1, 'eval', 'p', 'ok', 'missing')",
            [at],
          ),
          /model_usage_called_at_ck/,
        );
    });

    it("has no column that can hold content or identify a person", async () => {
      const columns = await pool.query<{ name: string; type: string; max: number | null }>(
        "select column_name as name, udt_name as type, character_maximum_length as max from information_schema.columns where table_schema = 'public' and table_name = 'model_usage'",
      );
      assert.equal(columns.rows.length, 17);
      const checks = await pool.query<{ def: string }>(
        "select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'model_usage'::regclass and contype = 'c'",
      );
      const planted = ["user_id", "account_id", "email", "wallet", "address", "session_id", "name"];
      for (const p of planted) assert.ok(namesAPerson(p), p);
      const comment = await pool.query<{ c: string }>(
        "select obj_description('model_usage'::regclass) as c",
      );
      assert.match(comment.rows[0]?.c ?? "", /never derived from a user, session, wallet or chat/);
      for (const c of columns.rows) {
        assert.ok(!namesAPerson(c.name), c.name);
        assert.ok(["uuid", "timestamptz", "int8", "numeric", "varchar"].includes(c.type), c.name);
        if (c.type !== "varchar") continue;
        assert.ok(c.max !== null && c.max <= 64, c.name);
        // Every text column is a closed list or a pattern with no spaces.
        assert.ok(
          checks.rows.some(({ def }) =>
            new RegExp(`\\(?\\(?${c.name}\\)?(::text)? (~|= ANY)`).test(def),
          ),
          c.name,
        );
      }
    });

    it("refuses values that are inconsistent, out of range or not an identifier", async () => {
      const bad: Partial<UsageRow>[] = [
        { surface: "support" },
        { outcome: "other" },
        { outcome: "failed" },
        { failureKind: "outage" },
        { outcome: "failed", failureKind: "because" },
        { usageStatus: "other" },
        { inputTokens: -1 },
        { outputTokens: 1_000_000_001 },
        // Counts and status must agree, and a cost needs every count, a model and a version.
        { inputTokens: null },
        { usageStatus: "missing" },
        { usageStatus: "missing", inputTokens: null },
        { model: null },
        { priceVersion: null },
        { costUsd: null },
        { costUsd: "-0.01" },
        { costUsd: "NaN" },
        { model: "two words" },
        { model: "name\n" },
        { model: "" },
        { provider: "two words" },
        { priceVersion: "Two words" },
        { model: "someone@example.com" },
        { model: `0x${"ab".repeat(20)}` },
        { requestId: "text" },
        // Not random: a version 1 id, a version 5 id (made from a name) and a padded number.
        { requestId: "6ba7b810-9dad-11d1-80b4-00c04fd430c8" },
        { requestId: "2ed6657d-e927-568b-95e1-2665a8aea6a2" },
        { callId: "00000000-0000-0000-0000-000000000042" },
      ];
      for (const over of bad)
        await assert.rejects(
          saveUsage(db, row(over)),
          // A failed CHECK, or text that is not a UUID.
          (e: Error & { cause?: { code?: string } }) =>
            ["23514", "22P02"].includes(e.cause?.code ?? ""),
          JSON.stringify(over),
        );
      assert.equal(await count(), 0);
      await saveUsage(
        db,
        row({
          outcome: "failed",
          failureKind: "malformed_response",
          usageStatus: "missing",
          model: null,
          inputTokens: null,
          priceVersion: null,
          costUsd: null,
        }),
      );
      assert.equal(await count(), 1);
    });

    it("stores a retried write once and keeps two equal calls apart", async () => {
      const one = row();
      await Promise.all([saveUsage(db, one), saveUsage(db, one), saveUsage(db, one)]);
      await saveUsage(db, { ...one, callId: randomUUID() });
      assert.equal(await count(), 2);

      // The first write lands but its reply is lost, so the recorder writes again.
      const logs: UsageLogLine[] = [];
      let writes = 0;
      const lossy = new Proxy(db, {
        get: (target, key) => {
          if (key !== "insert") return Reflect.get(target, key) as unknown;
          return (table: typeof schema.modelUsage) => ({
            values: (r: UsageRow) => ({
              onConflictDoNothing: async (c: { target: typeof schema.modelUsage.callId }) => {
                await target.insert(table).values(r).onConflictDoNothing(c);
                writes += 1;
                if (writes === 1) throw new Error("connection lost");
              },
            }),
          });
        },
      });
      const model = createGatedModel({
        primary: told("p", [reply()]),
        usage: recorder(logs, {}, lossy),
      });
      assert.equal((await model.complete(request())).ok, true);
      assert.deepEqual([writes, await count(), logs.length], [2, 3, 0]);
    });

    it("totals equal a recorded fixture, by day, surface and model", async () => {
      const logs: UsageLogLine[] = [];
      const run = async (steps: unknown[], over: Partial<UsageRecorderOptions>) => {
        const model = createGatedModel({ primary: told("p", steps), usage: recorder(logs, over) });
        for (const _ of steps) await model.complete(request());
      };
      const late = { now: () => MIDNIGHT + DAY - 1 };
      const next = { now: () => MIDNIGHT + DAY };
      await run([reply(), reply({ stop: "refusal" })], { surface: "home_chat" });
      await run([reply({ model: "claude-unknown" }), throwing({ status: 500 })], late);
      await run([reply({ usage: { ...FULL_USAGE, outputTokens: NaN } })], late);
      await run([reply()], next);
      assert.deepEqual(logs, []);

      const groups = await usageByDay(db, { fromMs: MIDNIGHT, toMs: MIDNIGHT + 2 * DAY });
      assert.deepEqual(
        groups.map((g) => [
          ...[g.day, g.surface, g.model, g.calls, g.refused, g.failed],
          ...[g.unpricedCalls, g.incompleteCounts, g.inputTokens, g.outputTokens, g.costUsd],
        ]),
        [
          ["2026-12-24", "eval", MODEL, 1, 0, 0, 1, 1, "1232", null, null],
          ["2026-12-24", "eval", "claude-unknown", 1, 0, 0, 1, 0, "1232", "210", null],
          ["2026-12-24", "eval", null, 1, 0, 1, 1, 1, null, null, null],
          ["2026-12-24", "home_chat", MODEL, 2, 1, 0, 0, 0, "2464", "420", "0.022476000000"],
          ["2026-12-25", "eval", MODEL, 1, 0, 0, 0, 0, "1232", "210", FULL_COST],
        ],
      );
      assert.deepEqual(await usageTotal(db, TODAY), {
        calls: 5,
        refused: 1,
        failed: 1,
        unpricedCalls: 3,
        unpricedBillable: 2,
        incompleteCounts: 2,
        inputTokens: String(4 * FULL_USAGE.inputTokens),
        outputTokens: String(3 * FULL_USAGE.outputTokens),
        cacheReadTokens: String(4 * FULL_USAGE.cacheReadTokens),
        cacheWrite5mTokens: String(4 * FULL_USAGE.cacheWrite5mTokens),
        cacheWrite1hTokens: String(4 * FULL_USAGE.cacheWrite1hTokens),
        costUsd: "0.022476000000",
      });
      const none = await usageTotal(db, { fromMs: 0, toMs: 1 });
      assert.deepEqual([none.calls, none.costUsd], [0, null]);
    });

    it("takes a record from every approved surface, support chat among them", async () => {
      const logs: UsageLogLine[] = [];
      for (const surface of USAGE_SURFACES) {
        const model = createGatedModel({
          primary: told("p", [reply()]),
          usage: recorder(logs, { surface }),
        });
        await model.complete(request());
      }
      assert.deepEqual(logs, []);
      const groups = await usageByDay(db, TODAY);
      assert.deepEqual(groups.map((g) => g.surface).sort(), [...USAGE_SURFACES].sort());
    });

    it("a price change does not rewrite what earlier calls cost", async () => {
      const models = (input: string) => ({
        [MODEL]: { input, output: "0", cacheRead: "0", cacheWrite5m: "0", cacheWrite1h: "0" },
      });
      const version = (name: string, day: string, input: string) => ({
        version: name,
        effectiveFrom: `${day}T00:00:00Z`,
        retrievedOn: day,
        source: "https://example.com/prices",
        models: models(input),
      });
      const first = version("v1", "2026-12-24", "1");
      const doc = (versions: unknown[]) =>
        priceBook([{ destination: "anthropic", note: "", versions }]);
      const call = async (prices: ReturnType<typeof doc>, atMs: number) => {
        const usage = recorder([], { prices, now: () => atMs });
        await createGatedModel({ primary: told("p", [reply()]), usage }).complete(request());
      };
      const stored = async () =>
        (await db.select().from(schema.modelUsage).orderBy(schema.modelUsage.calledAt)).map((r) => [
          r.priceVersion,
          r.costUsd,
        ]);
      await call(doc([first]), NOON);
      assert.deepEqual(await stored(), [["v1", "0.001232000000"]]);
      await call(doc([first, version("v2", "2026-12-25", "2")]), NOON + DAY);
      assert.deepEqual(await stored(), [
        ["v1", "0.001232000000"],
        ["v2", "0.002464000000"],
      ]);
    });

    const budget = (over: Partial<ModelBudget> = {}): ModelBudget => ({
      budgetUsd: 10,
      thresholds: [0.5, 0.8],
      periodStartMs: MIDNIGHT,
      periodEndMs: MIDNIGHT + DAY,
      nowMs: NOON,
      ...over,
    });

    it("raises one alert per threshold crossed, with concurrent and repeated runs", async () => {
      await saveUsage(db, row({ costUsd: "4.99" }));
      assert.deepEqual((await checkModelBudget(db, budget())).alerted, []);
      await saveUsage(db, row({ costUsd: "0.01" }));
      const runs = await Promise.all(
        Array.from({ length: 6 }, () => checkModelBudget(db, budget())),
      );
      assert.deepEqual(
        runs.flatMap((r) => r.alerted),
        [0.5],
      );
      assert.deepEqual((await checkModelBudget(db, budget())).alerted, []);
      await saveUsage(db, row({ costUsd: "4" }));
      const both = await Promise.all([
        checkModelBudget(db, budget()),
        checkModelBudget(db, budget()),
      ]);
      assert.deepEqual(
        both.flatMap((r) => r.alerted),
        [0.8],
      );
      const raised = await alerts();
      assert.deepEqual(
        raised.map((a) => a.title.replace(/^\w+ priority: /, "")),
        ["model spend has reached 50% of its budget", "model spend has reached 80% of its budget"],
      );
      // Another period is another budget.
      await saveUsage(db, row({ calledAt: new Date(NOON + DAY), costUsd: "5" }));
      const tomorrow = budget({
        periodStartMs: MIDNIGHT + DAY,
        periodEndMs: MIDNIGHT + 2 * DAY,
        nowMs: NOON + DAY,
      });
      assert.deepEqual((await checkModelBudget(db, tomorrow)).alerted, [0.5]);
      // On the operator's page, and not mistaken for the monitor's own "falling behind" alert.
      const view = await operatorView(db, MIDNIGHT);
      assert.equal(view.alerts.length, 3);
      assert.deepEqual(
        view.alerts[0]?.deliveries.map((d) => d.outcome),
        ["shown"],
      );
      assert.equal(await behindAlertedSince(db, MIDNIGHT), false);
    });

    it("reports unpriced calls instead of counting them as free", async () => {
      const unpriced = { priceVersion: null, costUsd: null };
      await saveUsage(db, row({ costUsd: "9" }));
      await saveUsage(db, row({ ...unpriced, model: "claude-unknown" }));
      const failed = { outcome: "failed", failureKind: "outage", usageStatus: "missing" };
      await saveUsage(db, row({ ...unpriced, ...failed, inputTokens: null }));
      const [a, b] = await Promise.all([
        checkModelBudget(db, budget({ thresholds: [0.9] })),
        checkModelBudget(db, budget({ thresholds: [0.9] })),
      ]);
      assert.deepEqual([a.totals.unpricedCalls, b.totals.unpricedBillable], [2, 2]);
      const raised = await alerts();
      assert.equal(raised.length, 2);
      const text = JSON.stringify(raised);
      assert.match(text, /2 model calls had no price and are not in this amount/);
      assert.match(text, /some model calls have no price/);
    });

    it("refuses a budget with no threshold or an unusable number, and raises nothing", async () => {
      await saveUsage(db, row({ costUsd: "9" }));
      for (const over of [
        { thresholds: [] },
        { thresholds: [NaN] },
        { budgetUsd: 0 },
        { budgetUsd: NaN },
        { nowMs: NaN },
        { periodEndMs: MIDNIGHT },
        // A window worked out from the clock, not a fixed period.
        { periodStartMs: NOON - DAY, periodEndMs: NOON },
        { periodEndMs: MIDNIGHT + DAY - 1 },
      ])
        await assert.rejects(checkModelBudget(db, budget(over)));
      assert.equal((await alerts()).length, 0);
    });

    it("counts every unpriced call that may have been billed, and alerts again as they grow", async () => {
      const unpriced = { priceVersion: null, costUsd: null };
      const none = {
        inputTokens: null,
        outputTokens: null,
        cacheReadTokens: null,
        cacheWrite5mTokens: null,
        cacheWrite1hTokens: null,
      };
      const missing = { ...unpriced, ...none, usageStatus: "missing", model: null };
      const failed = { ...missing, outcome: "failed", failureKind: "outage" };
      const steps = async () =>
        (await alerts())
          .map(
            (a) =>
              /^(\d+) model calls? that may have been billed/.exec(
                (a.happened as string[])[0] ?? "",
              )?.[1],
          )
          .filter((n) => n !== undefined);
      const check = async () => (await checkModelBudget(db, budget())).totals.unpricedBillable;
      // A failed call with no count at all was not billed as far as anyone can tell.
      await saveUsage(db, row(failed));
      assert.equal(await check(), 0);
      assert.deepEqual(await steps(), []);
      await saveUsage(db, row({ ...failed, failureKind: "malformed_response" }));
      assert.equal(await check(), 1);
      let expected = 1;
      for (const key of Object.keys(none)) {
        await saveUsage(db, row({ ...failed, [key]: 3 }));
        expected += 1;
        assert.equal(await check(), expected, key);
      }
      assert.deepEqual(await steps(), ["1"]);
      const more = async (n: number) => {
        for (let i = 0; i < n; i += 1) await saveUsage(db, row(missing));
        await check();
        await check();
      };
      await more(3);
      assert.deepEqual(await steps(), ["1"]);
      await more(1);
      assert.deepEqual(await steps(), ["1", "10"]);
      await more(89);
      assert.deepEqual(await steps(), ["1", "10"]);
      await more(1);
      assert.deepEqual(await steps(), ["1", "10", "100"]);
    });

    it("a budget is its amount and both ends of its period; a repeated threshold alerts once", async () => {
      await saveUsage(db, row({ costUsd: "9" }));
      const run = async (over: Partial<ModelBudget>) =>
        (await checkModelBudget(db, budget({ thresholds: [0.5, 0.5], ...over }))).alerted;
      const first = await checkModelBudget(db, budget({ thresholds: [0.5, 0.5] }));
      assert.deepEqual([first.alerted, first.status.crossed], [[0.5], [0.5]]);
      assert.deepEqual(await run({}), []);
      assert.deepEqual(await run({ budgetUsd: 11 }), [0.5]);
      assert.deepEqual(await run({ periodEndMs: MIDNIGHT + 2 * DAY }), [0.5]);
      assert.deepEqual(await run({ periodStartMs: MIDNIGHT - DAY }), [0.5]);
      assert.equal((await alerts()).length, 4);
    });

    it("prints a small budget as an amount, not as zero", async () => {
      await saveUsage(db, row({ costUsd: "0.0004" }));
      await checkModelBudget(db, budget({ budgetUsd: 0.0005 }));
      const text = JSON.stringify(await alerts());
      assert.match(text, /\$0\.00040 of \$0\.00050 spent/);
      assert.ok(!text.includes("$0.00 "));
    });

    it("never rounds spend up to the budget, or a small threshold to 0%", async () => {
      await saveUsage(db, row({ costUsd: "0.9999" }));
      await checkModelBudget(db, budget({ budgetUsd: 1, thresholds: [0.0001, 0.29, 0.955] }));
      const raised = await alerts();
      assert.deepEqual(
        raised.map((a) => /reached (.*) of its/.exec(a.title)?.[1]),
        ["0.01%", "29%", "95.5%"],
      );
      assert.match(JSON.stringify(raised), /\$0\.9999 of \$1\.0000 spent/);
    });

    it("an alert dated in the future does not silence later ones", async () => {
      assert.equal(await alertRecordsLost(db, NOON + 30 * DAY), "raised");
      assert.equal(await alertRecordsLost(db, NOON), "raised");
      assert.equal(await alertRecordsLost(db, NOON + 1), "known");
    });

    it("an alert from a server whose clock is up to a minute ahead still counts", async () => {
      assert.equal(await alertRecordsLost(db, NOON + 60_000), "raised");
      assert.equal(await alertRecordsLost(db, NOON), "known");
      assert.equal(await alertRecordsLost(db, NOON - 1), "raised");
    });

    it("a recorder asks once when the operator has already been told", async () => {
      assert.equal(await alertRecordsLost(db, NOON), "raised");
      let asked = 0;
      // Only an alert takes a connection of its own from the pool.
      const watched = new Proxy(db, {
        get: (target, key) => {
          if (key === "$client") asked += 1;
          return Reflect.get(target, key) as unknown;
        },
      });
      const logs: UsageLogLine[] = [];
      const own = recorder(logs, { surface: "refused" as "eval" }, watched);
      for (let i = 0; i < 3; i += 1) await own.begin("p", "anthropic").answered(reply());
      assert.deepEqual([logs.length, asked, (await alerts()).length], [3, 1, 1]);
    });

    /** As the server's pool, but the client gives up on a statement after 300 ms. */
    const onShortPool = async (use: (own: pg.Pool, ownDb: DB) => Promise<void>) => {
      const own = new pg.Pool({
        connectionString: url,
        max: 2,
        query_timeout: 300,
        application_name: "a9-short",
      });
      try {
        await use(own, drizzle({ client: own, schema }));
      } finally {
        await own.end();
      }
    };
    /** Later writes on that pool are seen by another session, and it holds nothing. */
    const assertClean = async (ownDb: DB) => {
      const before = await count();
      const kept = Array.from({ length: 6 }, () => row());
      for (const r of kept) await saveUsage(ownDb, r);
      await Promise.all(Array.from({ length: 4 }, () => saveUsage(ownDb, row())));
      assert.equal(await count(), before + 10, "writes reported as saved are saved");
      const open = await pool.query<{ state: string; locks: string }>(
        "select state, (select count(*) from pg_locks l where l.pid = a.pid and l.locktype <> 'virtualxid') as locks from pg_stat_activity a where application_name = 'a9-short' and (xact_start is not null or exists (select from pg_locks l where l.pid = a.pid))",
      );
      assert.deepEqual(open.rows, []);
    };
    const runIdOf = (key: string) =>
      `MU-${createHash("sha256").update(key).digest("hex").slice(0, 36)}`;

    it("an alert whose lock is held returns at once, is not taken as sent, and leaves the pool clean", async () => {
      await onShortPool(async (_own, ownDb) => {
        await saveUsage(db, row({ costUsd: "6" }));
        const b = budget({ thresholds: [0.5] });
        const holder = await pool.connect();
        try {
          await holder.query("begin");
          for (const key of [
            "records-lost",
            `budget|10|${String(MIDNIGHT)}|${String(MIDNIGHT + DAY)}|threshold 0.5`,
          ])
            await holder.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
              runIdOf(key),
            ]);
          const results = await Promise.allSettled([
            alertRecordsLost(ownDb, NOON),
            checkModelBudget(ownDb, b).then((r) => r.alerted),
          ]);
          assert.deepEqual(
            results.map((r) => (r.status === "fulfilled" ? r.value : "rejected")),
            ["busy", []],
          );
          // A different alert is not held up by those locks.
          const other = await checkModelBudget(ownDb, { ...b, budgetUsd: 11 });
          assert.deepEqual(other.alerted, [0.5]);
        } finally {
          await holder.query("rollback");
          holder.release();
        }
        await assertClean(ownDb);
        assert.equal(await alertRecordsLost(ownDb, NOON), "raised");
        assert.deepEqual((await checkModelBudget(ownDb, b)).alerted, [0.5]);
      });
    });

    it("an alert's limits hold inside its transaction only", async () => {
      await onShortPool(async (own, ownDb) => {
        const settings = async () =>
          (
            await own.query<{ s: string }>(
              "select concat_ws('|', pg_backend_pid(), current_setting('statement_timeout'), current_setting('idle_in_transaction_session_timeout')) as s",
            )
          ).rows[0]?.s;
        const before = await settings();
        assert.equal(await alertRecordsLost(ownDb, NOON), "raised");
        // The same connection, with the limits it had: later queries on it are not cut short.
        assert.equal(own.totalCount, 1);
        assert.equal(await settings(), before);

        // What the transaction itself runs under, told by a trigger that refuses the alert.
        await pool.query(
          "create function a9_tell() returns trigger language plpgsql as $$ begin raise exception 'A9 % % %', current_setting('statement_timeout'), current_setting('idle_in_transaction_session_timeout'), current_setting('transaction_isolation'); end $$",
        );
        try {
          await pool.query(
            "create trigger a9_tell before insert on monitor_alerts for each row execute function a9_tell()",
          );
          await assert.rejects(
            alertRecordsLost(ownDb, NOON + 2 * 3_600_000),
            (e: Error & { cause?: Error }) =>
              e.cause?.message === "A9 150ms 10s read committed" || assert.fail(e.cause?.message),
          );
        } finally {
          await pool.query("drop function a9_tell() cascade");
        }
      });
    });

    it("a statement blocked by a table lock or an unfinished insert leaves the pool clean", async () => {
      await onShortPool(async (own, ownDb) => {
        const holder = await pool.connect();
        const same = row();
        try {
          await holder.query("begin");
          await holder.query("lock table monitor_alerts in access exclusive mode");
          // Another session is part way through storing the same call id.
          await drizzle({ client: holder, schema }).insert(schema.modelUsage).values(same);
          const results = await Promise.allSettled([
            alertRecordsLost(ownDb, NOON),
            saveUsage(ownDb, same),
          ]);
          assert.deepEqual(
            results.map((r) => r.status),
            ["rejected", "rejected"],
          );
          // The server gave up first (57014, statement timeout), not the client.
          const [alert] = results;
          const reason = alert.status === "rejected" ? (alert.reason as Error) : null;
          assert.equal((reason?.cause as { code?: string } | undefined)?.code, "57014");
          assert.equal(own.totalCount, 0, "a connection that saw an error is not reused");
        } finally {
          await holder.query("rollback");
          holder.release();
        }
        await sleepUntilIdle();
        await assertClean(ownDb);
        assert.equal(await alertRecordsLost(ownDb, NOON), "raised");
      });
    });
    /** The server notices a closed connection only when the wait it was in ends. */
    const sleepUntilIdle = async () => {
      for (let i = 0; i < 50; i += 1) {
        const left = await pool.query(
          "select 1 from pg_stat_activity where application_name = 'a9-short' and state <> 'idle'",
        );
        if (left.rows.length === 0) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.fail("a connection is still at work");
    };

    it("a forced write failure leaves the answer unchanged and raises one alert", async () => {
      const logs: UsageLogLine[] = [];
      // A surface the table refuses: the database itself fails every write.
      const failing = () => recorder(logs, { surface: PLANTED.message as "eval" });
      const plain = await createGatedModel({ primary: told("p", [reply()]) }).complete(request());
      const answers = await Promise.all(
        Array.from({ length: 5 }, async () => {
          const model = createGatedModel({
            primary: told("p", [reply(), reply()]),
            usage: failing(),
          });
          await model.complete(request());
          return model.complete(request());
        }),
      );
      for (const a of answers) assert.deepEqual(a, plain);
      assert.deepEqual([await count(), logs.length, (await alerts()).length], [0, 10, 1]);
      assert.equal(await alertRecordsLost(db, NOON + 3_600_001), "raised");
      assert.ok(!JSON.stringify([logs, await alerts()]).includes("PLANTED"));
    });

    it("no planted text reaches the table, the log or an alert", async () => {
      const logs: UsageLogLine[] = [];
      const steps = [
        reply({ usage: { ...FULL_USAGE, inputTokens: PLANTED.usage, note: PLANTED.usage } }),
        reply({ model: PLANTED.model, note: PLANTED.answer }),
        reply({ stop: PLANTED.answer }),
        throwing(Object.assign(new Error(PLANTED.error), { status: 400, body: PLANTED.error })),
      ];
      const model = createGatedModel({
        primary: told("p", steps),
        usage: recorder(logs),
      });
      for (const _ of steps) await model.complete(request());
      await checkModelBudget(db, budget({ budgetUsd: 0.0001 }));
      const kept = await pool.query<{ t: string }>(
        "select t::text from model_usage t union all select a::text from monitor_alerts a union all select d::text from monitor_alert_deliveries d",
      );
      assert.ok(kept.rows.length > steps.length);
      assert.ok(!/PLANTED/.test(JSON.stringify([kept.rows, logs])));
    });
  },
);
