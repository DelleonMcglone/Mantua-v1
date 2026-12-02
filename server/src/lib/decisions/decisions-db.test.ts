/**
 * Task 033 — decisions on the scratch database: opening the same game and
 * contract again resumes the open decision (from any device or from
 * chat); a step runs the module through the assistant's tool layer and is
 * appended with its source, inputs and timing; a step that needs a
 * contract refuses without one; nothing can be edited; the watchlist keeps
 * the latest entry.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { runStep } from "./steps.ts";
import { addStep, openDecision, stepsOf } from "./store.ts";
import { slateRows, watchlistView } from "./slate.ts";
import { watch, watchlistNow } from "./watchlist.ts";
import { stepTimings } from "./timing-read.ts";
import { decisionView } from "./view.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const NOW = Date.parse("2026-11-29T15:00:00Z");
const GAME = "2026_13_NYJ_MIA";
const ctx = { now: NOW, actor: "user" as const, accountId: "paper-1" };

void describe(
  "decisions on stored data (Task 033)",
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

    it("resumes the open decision on the same game and contract", async () => {
      const o = {
        gameId: GAME,
        contractId: null,
        side: null,
        origin: "slate",
        conversationId: null,
      };
      const a = await openDecision(db, o, NOW);
      assert.equal(a.resumed, false);
      assert.match(a.decision.id, /^D-/);
      const b = await openDecision(db, { ...o, origin: "chat" }, NOW + 60_000);
      assert.equal(b.resumed, true);
      assert.equal(b.decision.id, a.decision.id);
      const c = await openDecision(db, { ...o, contractId: "PM-X" }, NOW);
      assert.notEqual(c.decision.id, a.decision.id);
      await addStep(
        db,
        a.decision.id,
        {
          kind: "settled",
          actor: "mantua",
          source: "test",
          ref: {},
          summary: "s",
          durationMs: null,
        },
        NOW,
      );
      const d = await openDecision(db, o, NOW + 120_000);
      assert.equal(d.resumed, false, "a settled decision is not resumed");
    });

    it("runs a step through the module and appends it with source and timing", async () => {
      const { decision } = await openDecision(
        db,
        {
          gameId: "2026_13_BUF_KC",
          contractId: null,
          side: null,
          origin: "slate",
          conversationId: null,
        },
        NOW,
      );
      const r = await runStep(db, decision, "findings", null, ctx);
      assert.ok(r.ok);
      const refused = await runStep(db, decision, "call", null, ctx);
      assert.deepEqual(refused, { ok: false, reason: "choose a contract on this game first" });
      const steps = await stepsOf(db, decision.id);
      assert.deepEqual(
        steps.map((s) => s.kind),
        ["opened", "findings"],
      );
      const f = steps.at(1);
      assert.ok(f);
      assert.equal(f.source, "Task 030");
      assert.deepEqual(f.ref["input"], { gameId: "2026_13_BUF_KC" });
      assert.equal(typeof f.durationMs, "number");
      assert.match(f.summary, /findings read$/);

      const v = await decisionView(db, decision.id, NOW);
      assert.ok(v);
      assert.equal(v.status, "open");
      assert.equal(v.next, "comparison");
      assert.equal(v.timeline.length, 2);
      assert.equal(v.account, "paper");
      assert.equal(await decisionView(db, "D-none", NOW), null);

      const t = await stepTimings(db, NOW - 1);
      assert.equal(t.targetMs, 3_000);
      assert.deepEqual(
        t.kinds.map((k) => [k.kind, k.steps, k.withinTarget]),
        [["findings", 1, true]],
        "the opened step has no duration and is left out",
      );
    });

    it("cannot edit or delete a decision or step", async () => {
      await assert.rejects(db.execute(sql`UPDATE decision_steps SET summary = 'x'`));
      await assert.rejects(db.execute(sql`DELETE FROM decisions`));
    });

    it("keeps the latest watchlist entry", async () => {
      await watch(db, "add", GAME, null, NOW);
      await watch(db, "add", "2026_13_BUF_KC", null, NOW + 1);
      await watch(db, "remove", GAME, null, NOW + 2);
      const w = await watchlistNow(db);
      assert.deepEqual(
        w.map((e) => e.gameId),
        ["2026_13_BUF_KC"],
      );
      const view = await watchlistView(db, NOW);
      assert.deepEqual(
        view.map((e) => [e.gameId, e.call, e.events]),
        [["2026_13_BUF_KC", null, []]],
        "no call is recorded on a game-only entry, and no events are stored",
      );
      const slate = await slateRows(db, NOW);
      assert.ok(Array.isArray(slate.rows));
    });
  },
);
