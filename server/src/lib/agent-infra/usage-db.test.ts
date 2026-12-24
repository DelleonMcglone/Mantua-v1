/**
 * Model usage records against a real Postgres: the guards and constraints
 * of the migration, idempotent writes, totals, prices and alerts. Needs a
 * migrated throwaway database (VENUE_TEST_DATABASE_URL); CI has none, so
 * this file is local evidence and is skipped there.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
import type { UsageRow } from "./usage-record.ts";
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
      db.execute(testWipe(["model_usage", "monitor_alert_deliveries", "monitor_alerts"]));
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
        unpricedAnswered: 2,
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
      assert.deepEqual([a.totals.unpricedCalls, b.totals.unpricedAnswered], [2, 1]);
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
      ])
        await assert.rejects(checkModelBudget(db, budget(over)));
      assert.equal((await alerts()).length, 0);
    });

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
      assert.equal(await alertRecordsLost(db, NOON + 3_600_001), true);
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
