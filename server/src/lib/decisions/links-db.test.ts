/**
 * Task 033 — links back to a decision and its timeline kept current from
 * other screens: a position's contract finds its decisions, a preview id
 * finds the decision that made it, a refreshed preview and an order placed
 * from it join that decision's timeline, a preview no decision made is
 * left alone, and the monitoring view reads every module without
 * computing anything.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { followConfirm, followRefresh } from "./follow.ts";
import { decisionOfPreview, decisionsOnContract } from "./links.ts";
import { monitorView } from "./monitor.ts";
import { addStep, openDecision, stepsOf } from "./store.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const NOW = Date.parse("2026-11-29T15:00:00Z");
const GAME = "2026_13_NYJ_MIA";
const step = (kind: "preview" | "call", ref: Record<string, unknown>) => ({
  kind,
  actor: "user" as const,
  source: "test",
  ref,
  summary: kind,
  durationMs: null,
});

void describe(
  "links back to decisions (Task 033)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const clean = () => db.execute(sql`TRUNCATE decision_steps, decisions, watchlist_entries`);
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await clean();
    });
    after(async () => {
      await clean();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    it("finds decisions by contract and by preview, and follows the preview", async () => {
      const open = { gameId: GAME, side: null, origin: "slate", conversationId: null };
      const own = await openDecision(db, { ...open, contractId: "PM-A" }, NOW);
      const chose = await openDecision(db, { ...open, contractId: null }, NOW + 1_000);
      await addStep(db, chose.decision.id, step("call", { input: { contractId: "PM-A" } }), NOW);
      await addStep(db, chose.decision.id, step("preview", { previewId: "P-1" }), NOW);
      assert.deepEqual(await decisionsOnContract(db, "PM-A"), [chose.decision.id, own.decision.id]);
      assert.deepEqual(await decisionsOnContract(db, "PM-none"), []);
      assert.equal(await decisionOfPreview(db, "P-1"), chose.decision.id);
      assert.equal(await decisionOfPreview(db, "P-other"), null);

      await followRefresh(db, "P-1", { id: "P-2", size: 12, call: "Actionable" }, NOW + 5_000);
      await followConfirm(
        db,
        "P-2",
        { status: "placed", orderId: "O-9", reasons: [] },
        NOW + 6_000,
      );
      await followConfirm(db, "P-2", { status: "blocked", reasons: ["limit"] }, NOW + 7_000);
      await followConfirm(db, "P-x", { status: "placed", orderId: "O-0", reasons: [] }, NOW);
      const steps = await stepsOf(db, chose.decision.id);
      assert.deepEqual(
        steps.map((s) => s.kind),
        ["opened", "call", "preview", "preview", "paper_order"],
      );
      assert.deepEqual(steps.at(3)?.ref, { previewId: "P-2", replaces: "P-1" });
      assert.deepEqual(steps.at(4)?.ref, { previewId: "P-2", orderId: "O-9", status: "placed" });
      assert.equal(steps.at(4)?.source, "Task 027");
    });

    it("builds the monitoring view from the modules' own reads", async () => {
      const { decision } = await openDecision(
        db,
        { gameId: GAME, contractId: "PM-B", side: "yes", origin: "position", conversationId: null },
        NOW,
      );
      const m = await monitorView(db, decision.id, NOW);
      assert.ok(m);
      assert.equal(m.account, "paper");
      assert.equal(m.position, null, "no paper position on the scratch contract");
      assert.equal(m.pnl, null);
      assert.equal(m.settled, null, "not settled yet");
      assert.ok(Array.isArray(m.events));
      assert.equal(typeof m.loadMs, "number");
      assert.equal(await monitorView(db, "D-none", NOW), null);
    });
  },
);
