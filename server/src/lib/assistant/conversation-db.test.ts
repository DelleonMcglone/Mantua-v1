/**
 * Task 032 — conversations on the scratch database: a turn is recorded
 * with its sources, checks, focus, model and prompt version; the next
 * turn of the same conversation (another session or device) sees the
 * earlier turns and keeps the focus; turns cannot be edited.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { env } from "../../env.ts";
import { msg, scripted, text, toolUse } from "../research/agent-fake.ts";
import { chat } from "./conversation.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const NOW = Date.parse("2026-11-29T15:00:00Z");

void describe(
  "assistant conversations on stored data (Task 032)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(sql`TRUNCATE assistant_turns, assistant_conversations`);
    });
    after(async () => {
      await db.execute(sql`TRUNCATE assistant_turns, assistant_conversations`);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    it("records a turn, then resumes the conversation with its history and focus", async () => {
      const first = scripted([
        msg([toolUse("compare_game", { gameId: "2026_12_NYJ_MIA" })], "tool_use"),
        msg([text("Task 009 has no stored explanation for this game.")], "end_turn"),
      ]);
      const a = await chat(db, first, null, "Compare Jets at Dolphins", NOW);
      assert.equal(a.mode, "model");
      assert.deepEqual(a.focus.gameIds, ["2026_12_NYJ_MIA"]);
      const rows = await db.select().from(schema.assistantTurns);
      assert.equal(rows[0]?.model, "claude-opus-5-5");
      assert.equal(rows[0]?.promptVersion, "assistant/3");
      assert.equal((rows[0]?.sources as { tool: string }[])[0]?.tool, "compare_game");

      const second = scripted([msg([text("Nothing new on that game.")], "end_turn")]);
      const b = await chat(db, second, a.conversationId, "anything new?", NOW + 60_000);
      assert.equal(b.conversationId, a.conversationId);
      const sent = second.calls[0];
      assert.deepEqual(
        sent.messages.slice(0, 3).map((m) => m.content),
        [
          "Compare Jets at Dolphins",
          "Task 009 has no stored explanation for this game.",
          "anything new?",
        ],
        "the earlier turn's question and answer, then the new message",
      );
      assert.match(JSON.stringify(sent.system), /2026_12_NYJ_MIA/);
    });

    it("offers the model the portfolio tools only while the owner's switch is on (plan B2)", async () => {
      const cfg = env as { PORTFOLIO_INTEL?: string | undefined };
      const was = cfg.PORTFOLIO_INTEL;
      const offered = async (setting: string | undefined) => {
        cfg.PORTFOLIO_INTEL = setting;
        const model = scripted([msg([text("Hello.")], "end_turn")]);
        await chat(db, model, null, "hi", NOW);
        return (model.calls[0].tools ?? []).map((t) => ("name" in t ? t.name : ""));
      };
      try {
        const off = await offered(undefined);
        assert.ok(off.includes("exposure") && !off.some((n) => /^portfolio_/.test(n)));
        const on = await offered("operator");
        assert.deepEqual(on, [...off, "portfolio_change", "portfolio_joint_risk"]);
      } finally {
        cfg.PORTFOLIO_INTEL = was;
      }
    });

    it("an unknown conversation id starts a new conversation; turns cannot be edited", async () => {
      const c = await chat(
        db,
        scripted([msg([text("Hello.")], "end_turn")]),
        "AC-missing",
        "hi",
        NOW,
      );
      assert.notEqual(c.conversationId, "AC-missing");
      await assert.rejects(db.execute(sql`UPDATE assistant_turns SET answer = 'x'`));
      await assert.rejects(db.execute(sql`DELETE FROM assistant_conversations`));
    });
  },
);
