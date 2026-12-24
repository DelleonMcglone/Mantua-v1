/**
 * A paper order on a contract the account already holds, through the real
 * path (preview, pre-trade checks, ledger): the per-position limit counts
 * what is held and what is ordered together.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { createPaperAccount } from "../paper-trading/accounts.ts";
import { book, CID, heartbeat, seedContract, WIPE } from "../paper-trading/paper-db-fake.ts";
import { placeOrder } from "../paper-trading/place.ts";
import { confirmedPreview } from "../paper-trading/preview-fixture.ts";
import { runPaperEngine } from "../paper-trading/tick.ts";
import type { OrderRequest } from "../paper-trading/types.ts";
import { micro } from "../pnl/dec.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
const T = Date.parse("2026-11-29T15:00:00Z");

void describe(
  "a paper order on a contract already held (Tasks 024 and 027)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const buy = async (quantity: string, t: number) => {
      const o: OrderRequest = {
        accountId: "paper-a",
        contractId: CID,
        side: "buy",
        kind: "market",
        quantity: micro(quantity),
        limitPrice: null,
        tif: "IOC",
        expiresAt: null,
        links: null,
        previewId: null,
      };
      const previewId = await confirmedPreview(db, o, t);
      return placeOrder(db, { ...o, previewId }, t, "live_paper");
    };
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(WIPE);
      await seedContract(db, T - 86_400_000);
      await heartbeat(db, T - 1000);
      await book(db, T - 1000, [["0.49", "5000"]], [["0.50", "5000"]]);
      await createPaperAccount(db, vault, {
        id: "paper-a",
        mode: "live_paper",
        strategy: "A",
        capital: micro("10000"),
        venue: "polymarket",
        at: T - 500,
      });
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("150 dollars held and 140 more is refused at the 200 limit; a size that fits is accepted", async () => {
      assert.equal((await buy("300", T)).state, "accepted");
      await heartbeat(db, T + 1500);
      assert.equal((await runPaperEngine(db, vault, "live_paper", T + 5000)).fills, 1);

      // held: 300 at 0.50 and the fee of 3.75; under the game limit of 3 percent with the order
      const over = await buy("280", T + 10_000);
      assert.equal(over.state, "rejected");
      assert.equal(over.reasons.length, 1);
      assert.match(
        over.reasons[0],
        /^check_exposure: maximum per position \(.+\): 293\.75 of 199\.\d+ dollars$/,
      );
      const fits = await buy("80", T + 11_000);
      assert.deepEqual([fits.state, fits.reasons], ["accepted", []]);
    });
  },
);
