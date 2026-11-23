/**
 * Task 033 — chat and the flow page hold one state: a decision opened in
 * the UI is resumed by chat's open_decision, a step chat runs lands on the
 * same timeline (as the chat's), the UI's view then shows it, and the
 * conversation is linked to a decision chat starts.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { decisionStepTool, decisionsTool, openDecisionTool } from "../assistant/tools-decisions.ts";
import { getDecision, openDecision } from "./store.ts";
import { decisionView } from "./view.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const NOW = Date.parse("2026-11-29T15:00:00Z");
const GAME = "2026_13_NYJ_MIA";

void describe(
  "chat and the flow page share decisions (Task 033)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    const ctx = { db, now: NOW, accountId: "paper-1", conversationId: "AC-1" };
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

    it("resumes and advances the UI's decision from chat", async () => {
      const ui = await openDecision(
        db,
        { gameId: GAME, contractId: null, side: null, origin: "slate", conversationId: null },
        NOW,
      );
      const opened = (await openDecisionTool.run(
        openDecisionTool.input.parse({ gameId: GAME }),
        ctx,
      )) as { resumed: boolean; decision: { id: string }; openIn: string };
      assert.equal(opened.resumed, true);
      assert.equal(opened.decision.id, ui.decision.id);
      assert.equal(opened.openIn, `/ops/flow?d=${ui.decision.id}`);

      const ran = (await decisionStepTool.run(
        decisionStepTool.input.parse({ decisionId: ui.decision.id, kind: "findings" }),
        ctx,
      )) as { step: string };
      assert.equal(ran.step, "findings");
      const refused = (await decisionStepTool.run(
        decisionStepTool.input.parse({ decisionId: ui.decision.id, kind: "thesis" }),
        ctx,
      )) as { refused?: string };
      assert.equal(refused.refused, "choose a contract on this game first");

      const v = await decisionView(db, ui.decision.id, NOW);
      assert.ok(v);
      assert.deepEqual(
        v.timeline.map((s) => [s.kind, s.actor]),
        [
          ["opened", "user"],
          ["findings", "chat"],
        ],
      );
      assert.equal(v.next, "comparison");

      const list = (await decisionsTool.run(decisionsTool.input.parse({}), ctx)) as {
        decisions: { id: string; next: string }[];
      };
      assert.deepEqual(
        list.decisions.map((d) => [d.id, d.next]),
        [[ui.decision.id, "comparison"]],
      );
    });

    it("links a decision chat starts to its conversation", async () => {
      const o = (await openDecisionTool.run(
        openDecisionTool.input.parse({ gameId: "2026_13_BUF_KC", contractId: "PM-1", side: "no" }),
        ctx,
      )) as { resumed: boolean; decision: { id: string } };
      assert.equal(o.resumed, false);
      const d = await getDecision(db, o.decision.id);
      assert.ok(d);
      assert.equal(d.origin, "chat");
      assert.equal(d.conversationId, "AC-1");
      assert.equal(d.side, "no");
    });
  },
);
