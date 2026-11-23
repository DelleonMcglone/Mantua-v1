/**
 * Task 033 — a decision left and resumed days later: the view is read
 * fresh, the preview it made is shown as expired (Task 028's frozen
 * expiry, not the flow's), a preview the user confirmed says so, and the
 * next step is still offered.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { WIPE } from "../paper-trading/paper-db-fake.ts";
import { snapshot } from "../preview/preview-fake.ts";
import { insertDecision, insertPreview } from "../preview/store.ts";
import type { Preview } from "../preview/types.ts";
import { addStep, openDecision } from "./store.ts";
import { decisionView } from "./view.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const NOW = Date.parse("2026-11-29T15:00:00Z");
const DAYS = 3 * 86_400_000;

const preview = (id: string): Preview =>
  ({
    id,
    createdAt: NOW,
    expiresAt: NOW + 60_000,
    settingsVersion: 1,
    input: {
      accountId: "paper-1",
      contractId: "PM-R",
      side: "yes",
      kind: "limit",
      size: 10,
      limitPrice: 0.42,
    },
    callNotice: null,
    call: "Pass",
    sections: [],
    blocked: [],
    needsPassAcknowledgement: true,
    confirm: { side: "yes", size: 10, limitPrice: 0.42, totalCostUsd: 4.3, maxLossUsd: 4.3 },
    sourceIds: snapshot().ids,
    refreshedFrom: null,
  }) as unknown as Preview;

void describe(
  "a decision resumed days later (Task 033)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const clean = async () => {
      await db.execute(sql`TRUNCATE decision_steps, decisions, watchlist_entries`);
      await db.execute(WIPE);
    };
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

    it("shows its old previews as expired and keeps offering the next step", async () => {
      const { decision } = await openDecision(
        db,
        {
          gameId: "2026_13_NYJ_MIA",
          contractId: "PM-R",
          side: "yes",
          origin: "slate",
          conversationId: null,
        },
        NOW,
      );
      for (const id of ["pv-a", "pv-b"]) {
        await insertPreview(db, preview(id), snapshot());
        await addStep(
          db,
          decision.id,
          {
            kind: "preview",
            actor: "user",
            source: "Task 028",
            ref: { previewId: id },
            summary: id,
            durationMs: 5,
          },
          NOW,
        );
      }
      await insertDecision(db, {
        previewId: "pv-b",
        at: NOW + 1_000,
        decision: "confirmed",
        size: 10,
        limitPrice: 0.42,
        acknowledgements: { pass: true },
        reason: "confirmed",
      });

      const fresh = await decisionView(db, decision.id, NOW + 1_000);
      assert.deepEqual(
        fresh?.previews.map((p) => [p.id, p.expired, p.decision]),
        [
          ["pv-a", false, null],
          ["pv-b", false, "confirmed"],
        ],
      );
      const later = await decisionView(db, decision.id, NOW + DAYS);
      assert.deepEqual(
        later?.previews.map((p) => [p.id, p.expired]),
        [
          ["pv-a", true],
          ["pv-b", true],
        ],
      );
      assert.equal(later.status, "open");
      assert.equal(later.next, "findings");
    });
  },
);
