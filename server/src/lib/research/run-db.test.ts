/**
 * Task 030 — a full research run on the scratch database with a scripted
 * model: findings stored with versions and checks, a rejected proposal
 * recorded with its reasons, conflicts and summaries stored, the rule
 * actions recorded, and every table insert-only.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import type Anthropic from "@anthropic-ai/sdk";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { parseInjuries } from "../adjust/injuries.ts";
import type { ModelClient } from "./agent/runtime.ts";
import { fakeReaders, fixtureCrosswalk, fixtureGames, fixtureText, NOW } from "./research-fake.ts";
import { runResearch } from "./run.ts";
import { latestFindings } from "./store.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const WIPE = sql`TRUNCATE research_runs, research_records, research_findings, research_conflicts, research_summaries, research_actions`;
const SCOPE = { kind: "game" as const, gameIds: ["2026_12_WAS_ARI"], asOfMs: NOW };
const m = (content: unknown[], stop: string) =>
  ({
    content,
    stop_reason: stop,
    usage: { input_tokens: 10, output_tokens: 10 },
  }) as unknown as Anthropic.Message;
const tool = {
  type: "tool_use",
  id: "t1",
  name: "list_source_records",
  input: { sourceId: "espn_site", feed: "injuries" },
};
const findings = (claims: { claim: string; excerpt: string; id: string }[]) =>
  JSON.stringify({
    findings: claims.map((c) => ({
      claim: c.claim,
      type: "injury_status",
      citations: [{ recordId: c.id, excerpt: c.excerpt }],
      retracts: null,
    })),
  });

function client(final: string): ModelClient {
  const q = [m([tool], "tool_use"), m([{ type: "text", text: final }], "end_turn")];
  return {
    create: () =>
      Promise.resolve(q.shift() ?? m([{ type: "text", text: '{"sentences":[]}' }], "end_turn")),
  };
}

void describe(
  "research runs on stored data (Task 030)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const readers = fakeReaders();
    const deps = (final: string) => ({
      client: client(final),
      readers,
      crosswalk: fixtureCrosswalk(),
      games: fixtureGames(),
      injuryRows: parseInjuries(fixtureText("injuries.csv")),
      openCalls: () =>
        Promise.resolve([
          {
            contractId: "tok-ari",
            side: "yes" as const,
            gameId: "2026_12_WAS_ARI",
            call: "Wait" as const,
          },
        ]),
    });
    let beckId = "";
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(WIPE);
      const recs = await readers.records("espn_site", "injuries");
      beckId = recs.find((r) => r.hints.names.includes("Carson Beck"))?.id ?? "";
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    it("stores findings with their checks, rejects what fails, and records the run", async () => {
      const r = await runResearch(
        db,
        deps(
          findings([
            {
              claim: "ESPN lists Carson Beck as out.",
              excerpt: "Carson Beck (QB) status: Out.",
              id: beckId,
            },
            {
              claim: "ESPN says Carson Beck will definitely start.",
              excerpt: "Carson Beck (QB) status: Out.",
              id: beckId,
            },
          ]),
        ),
        SCOPE,
        undefined,
        () => NOW,
      );
      assert.equal(r.status, "ok");
      assert.equal(r.accepted, 1);
      assert.equal(r.rejected.length, 1);
      const [f] = await latestFindings(db, ["2026_12_WAS_ARI"]);
      assert.equal(f.importance, "high");
      assert.equal(f.inMantua.reflected, "no", "Mantua's week 12 input has no status yet");
      assert.equal(f.priced.judgement, "no_market_data");
      assert.equal(r.summaries[0]?.summary.writer, "template");
      assert.deepEqual(r.actions.map((a) => a.rule).sort(), ["R-1", "R-2", "R-3"]);
      const runs = await db.select().from(schema.researchRuns);
      assert.equal(runs[0]?.model, "claude-opus-5-5");
      assert.equal(runs[0]?.promptVersion, "research-findings/1");
      const recs = await db.select().from(schema.researchRecords);
      assert.ok(recs.length > 0 && recs.every((x) => x.excerpt.split(/\s+/).length <= 20));
    });

    it("a second run with nothing new adds no version; tables refuse edits", async () => {
      await runResearch(
        db,
        deps(
          findings([
            {
              claim: "ESPN lists Carson Beck as out.",
              excerpt: "Carson Beck (QB) status: Out.",
              id: beckId,
            },
          ]),
        ),
        SCOPE,
        undefined,
        () => NOW + 60_000,
      );
      const rows = await db.select().from(schema.researchFindings);
      assert.equal(rows.length, 1);
      await assert.rejects(db.execute(sql`UPDATE research_findings SET claim = 'x'`));
      await assert.rejects(db.execute(sql`DELETE FROM research_runs`));
    });

    it("a failed agent run is recorded with no findings", async () => {
      const before = (await db.select().from(schema.researchFindings)).length;
      const r = await runResearch(db, deps("not json"), SCOPE, undefined, () => NOW);
      assert.equal(r.status, "invalid_output");
      assert.equal((await db.select().from(schema.researchFindings)).length, before);
    });
  },
);
