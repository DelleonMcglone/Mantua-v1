/**
 * Plan B1 on a real Postgres (only when VENUE_TEST_DATABASE_URL is set,
 * under the lock the other database tests share): the venue comparison
 * leaves one line on the operator's events page per conversation and game.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pgTypes from "pg";

const url = process.env["VENUE_TEST_DATABASE_URL"];
process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] = url ?? "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { env } = await import("../../env.ts");
const { db } = await import("../../db/client.ts");
const { operatorView } = await import("../events/view-read.ts");
const { testWipe } = await import("../test-wipe.ts");
const { compareGame, comparisonLine } = await import("./tools-slate.ts");
const { runStep } = await import("../decisions/steps.ts");
const { openDecision } = await import("../decisions/store.ts");
const pg = (await import("pg")).default;

const NOW = Date.parse("2026-11-20T12:00:00Z");
const GAME = "2026_12_NYJ_MIA";
const settings = env as { MARKET_INTEL?: string | undefined };

void describe(
  "the venue comparison on /ops/events (plan B1)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    let lock: pgTypes.PoolClient | null = null;
    const wipe = () =>
      db.execute(
        testWipe(["monitor_alerts", "monitor_alert_deliveries", "decision_steps", "decisions"]),
      );
    const ask = (conversationId?: string) =>
      compareGame.run(
        { gameId: GAME },
        { db, now: NOW, accountId: "none", ...(conversationId ? { conversationId } : {}) },
      );
    const lines = async () => (await operatorView(db, NOW - 1000)).alerts;
    const settle = () => new Promise((r) => setTimeout(r, 300));
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await wipe();
    });
    after(async () => {
      settings.MARKET_INTEL = undefined;
      await wipe();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
      await (db as unknown as { $client: pgTypes.Pool }).$client.end();
    });

    void it("off, or asked outside a conversation: none", async () => {
      settings.MARKET_INTEL = undefined;
      await ask("C-1");
      settings.MARKET_INTEL = "operator";
      await ask();
      await settle();
      assert.deepEqual(await lines(), []);
    });

    void it("a step of the decision flow leaves one for its decision; another game, another one", async () => {
      settings.MARKET_INTEL = "operator";
      await wipe();
      const o = {
        gameId: GAME,
        contractId: null,
        side: null,
        origin: "test",
        conversationId: null,
      };
      const { decision } = await openDecision(db, o, NOW);
      const ctx = { now: NOW, actor: "user", accountId: "none" } as const;
      for (let k = 0; k < 2; k += 1) {
        const r = await runStep(db, decision, "comparison", null, ctx);
        assert.ok(r.ok);
        await settle();
      }
      await compareGame.run(
        { gameId: "2026_12_NYJ_NE" },
        { db, now: NOW, accountId: "none", decisionId: decision.id },
      );
      await settle();
      assert.deepEqual(
        (await lines()).map((l) => l.happened[0]).sort(),
        ["2026_12_NYJ_MIA", "2026_12_NYJ_NE"].map(
          (g) => `decision ${decision.id}, game ${g}: venue rows were read`,
        ),
      );
      await wipe();
    });

    void it("on: one per conversation and game, which says that rows were read", async () => {
      settings.MARKET_INTEL = "operator";
      await ask("C-1");
      for (let k = 0; k < 200 && (await lines()).length < 1; k += 1)
        await new Promise((r) => setTimeout(r, 10));
      await ask("C-1");
      await settle();
      const [line, ...more] = await lines();
      assert.ok(line);
      assert.equal(more.length, 0);
      assert.deepEqual(
        [line.priority, line.happened, line.mantuaDid, line.link],
        [
          "low",
          [`conversation C-1, game ${GAME}: venue rows were read`],
          ["read the rows whose source is cleared and withheld any that is restricted"],
          "/ops/events?about=venue-comparison",
        ],
      );
    });
  },
);

void describe("the line of a venue comparison (plan B1)", () => {
  const row = (restriction: "restricted" | "permitted") =>
    ({ restriction }) as unknown as Parameters<typeof comparisonLine>[2][number];
  void it("says that rows were read only when one is not restricted, and none for no row or no asker", () => {
    const asker = { conversationId: "C-1" };
    const some = comparisonLine(GAME, asker, [row("restricted"), row("permitted")]);
    assert.match(some?.happened[0] ?? "", /venue rows were read$/);
    assert.match(some?.mantuaDid[0] ?? "", /withheld any that is restricted/);
    const none = comparisonLine(GAME, asker, [row("restricted")]);
    assert.match(none?.happened[0] ?? "", /every venue row was restricted$/);
    assert.equal(comparisonLine(GAME, asker, []), null);
    assert.equal(comparisonLine(GAME, {}, [row("restricted")]), null);
  });
});
