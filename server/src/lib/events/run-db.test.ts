/**
 * Task 031 — a monitor run on the scratch database: a research finding
 * and a market jump become events; the open preview is invalidated (Task
 * 028 then refuses it), the wait is re-evaluated, the timing flag set,
 * alerts stored for the operator and an opted-in user with their
 * deliveries, the run recorded with its latency; a second run repeats
 * nothing; every table refuses edits.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { fixtureCrosswalk, fixtureGames } from "../research/research-fake.ts";
import { DEFAULT_ALERT_SETTINGS } from "./alert-settings.ts";
import { alertSettingsOf } from "./log-read.ts";
import { invalidationsOf } from "./preview-read.ts";
import { saveAlertSettings } from "./view-read.ts";
import { runMonitor } from "./run.ts";
import { seedMonitor, WIPE_EVENTS } from "./run-db-fake.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const NOW = Date.parse("2026-11-29T15:00:00Z");
const push = {
  keys: null,
  store: {
    subscriptionsFor: () => Promise.resolve([]),
    claimDelivery: () => Promise.resolve(true),
    remove: () => Promise.resolve(),
  },
  send: () => Promise.reject(new Error("no push in tests")),
};

void describe(
  "event monitor runs on stored data (Task 031)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const env = () => ({
      games: fixtureGames(),
      crosswalk: fixtureCrosswalk(),
      reportRows: [],
      flags: { recordCalls: false, recordTheses: false },
      push,
    });
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(WIPE_EVENTS);
      await seedMonitor(db, NOW);
      await db.insert(schema.eventAlertSettings).values({
        userId: "u1",
        version: 1,
        settings: { ...DEFAULT_ALERT_SETTINGS, quietHours: null },
        createdAt: new Date(NOW - 86_400_000),
      });
    });
    after(async () => {
      await db.execute(WIPE_EVENTS);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    it("detects, routes, alerts, delivers and records the run", async () => {
      const r = await runMonitor(db, env(), NOW);
      const types = r.events.map((e) => e.type).sort();
      assert.deepEqual(
        types,
        ["injury_status", "market_move"],
        JSON.stringify(r.events.map((e) => e.summary)),
      );
      const kinds = new Set(r.actions.map((a) => a.action.kind));
      for (const k of ["invalidate_preview", "reassess_call", "fire_wait", "timing_flag"])
        assert.ok(kinds.has(k as never), k);
      const reasons = await invalidationsOf(db, "PV-ARI", NOW + 1);
      assert.ok(reasons.length >= 1 && reasons.every((x) => /event E-/.test(x)));
      const fired = r.actions.find((a) => a.action.kind === "fire_wait");
      assert.match(fired?.said ?? "", /tok-ari/, "re-evaluated, or why it could not be");
      const alerts = await db.select().from(schema.monitorAlerts);
      assert.deepEqual([...new Set(alerts.map((a) => a.userId))].sort(), ["operator", "u1"]);
      const deliveries = await db.select().from(schema.monitorAlertDeliveries);
      assert.ok(deliveries.some((d) => d.channel === "in_app" && d.outcome === "shown"));
      assert.ok(
        deliveries.some((d) => d.channel === "push" && ["disabled", "off"].includes(d.outcome)),
      );
      const runs = await db.select().from(schema.monitorRuns);
      assert.equal(runs.length, 1);
      assert.ok((runs[0]?.latency as { status: { n: number } }).status.n >= 0);
      const flags = await db.select().from(schema.eventTimingFlags);
      assert.equal(flags[0]?.explained, true, "the Beck news 20 minutes earlier explains the move");
    });

    it("saving alert settings adds a version; the latest is read back", async () => {
      const v = await saveAlertSettings(db, "u1", { ...DEFAULT_ALERT_SETTINGS, push: false }, NOW);
      assert.equal(v, 2);
      assert.deepEqual(await alertSettingsOf(db, "u1"), {
        version: 2,
        settings: { ...DEFAULT_ALERT_SETTINGS, push: false },
      });
    });

    it("a second run repeats no event and no alert; every table refuses edits", async () => {
      const events = (await db.select().from(schema.monitorEvents)).length;
      const alerts = (await db.select().from(schema.monitorAlerts)).length;
      await runMonitor(db, env(), NOW + 600_000);
      assert.equal((await db.select().from(schema.monitorEvents)).length, events);
      assert.equal((await db.select().from(schema.monitorAlerts)).length, alerts);
      for (const t of [
        "monitor_events",
        "monitor_actions",
        "monitor_alerts",
        "monitor_runs",
        "preview_event_invalidations",
        "event_timing_flags",
        "event_alert_settings",
        "monitor_alert_deliveries",
      ])
        await assert.rejects(db.execute(sql.raw(`DELETE FROM ${t}`)), t);
    });
  },
);
