/**
 * Two paper accounts holding one contract in different quantities, on a
 * real Postgres (runs only when VENUE_TEST_DATABASE_URL is set). The exit
 * value depends on the quantity sold into the book, so each position is
 * valued by its own mark, whichever account is read first.
 *
 * The book bids 100 at 0.49 and 2000 at 0.40; the taker fee is 0.05·p·(1−p):
 *
 *   1000 contracts   49 + 900 × 0.40 = 409, less 1.2495 + 10.80   396.9505
 *     10 contracts   4.90, less 0.12495                             4.77505
 */

import { after, before, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { exposureTool, riskTool } from "../assistant/tools-portfolio.ts";
import { monitorView } from "../decisions/monitor.ts";
import { addStep, openDecision } from "../decisions/store.ts";
import { getExposure } from "../exposure/get-exposure.ts";
import { exposureInputs } from "../exposure/positions-read.ts";
import {
  book,
  CID,
  heartbeat,
  seedContract,
  status,
  WIPE,
} from "../paper-trading/paper-db-fake.ts";
import { confirmedPreview } from "../paper-trading/preview-fixture.ts";
import { micro } from "../pnl/dec.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import { riskPart } from "../preview/sources-parts.ts";
import { portfolioReport } from "../risk/report-read.ts";
import { buy, ev, HOUR, PAPER } from "./ledger-fake.ts";
import { marksAt } from "./mark-read.ts";
import { held } from "./positions.ts";
import { getBalances, getPositions } from "./read.ts";
import { renderPortfolio } from "./render.ts";
import { portfolioStateAt } from "./state-read.ts";
import { appendEvents, createAccount } from "./store.ts";
import { vaultFrom } from "./vault.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 22).toString("base64"));
const T = Date.parse("2026-11-29T15:00:00Z");
const GAME = "2026_12_MIA_BUF";
const BIG = 396.9505;
const SMALL = 4.77505;
const near = (a: number | null | undefined, b: number, what: string) => {
  assert.ok(
    typeof a === "number" && Math.abs(a - b) < 1e-6,
    `${what}: ${String(a)}, not ${String(b)}`,
  );
};
const cents = (x: number) => Math.round(x * 100) / 100;

void describe(
  "one contract held in two accounts (Postgres)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const clean = async () => {
      await db.execute(WIPE);
      await db.execute(sql`TRUNCATE decision_steps, decisions, watchlist_entries`);
      await db.delete(schema.canonicalGames).where(eq(schema.canonicalGames.gameId, GAME));
    };
    /** Accounts are read in the order of their ids: `quantities` gives a-first, then b-second. */
    const seed = async (quantities: readonly number[]) => {
      await clean();
      await seedContract(db, T - 48 * HOUR);
      await db.insert(schema.canonicalGames).values({
        gameId: GAME,
        season: 2026,
        week: 12,
        seasonType: "REG",
        homeTeamKey: "nfl:BUF",
        awayTeamKey: "nfl:MIA",
        kickoffAt: new Date(T + 48 * HOUR),
        neutralSite: false,
      });
      await status(db, T - 1000, "open");
      await book(
        db,
        T - 1000,
        [
          ["0.49", "100"],
          ["0.40", "2000"],
        ],
        [["0.50", "2000"]],
      );
      await heartbeat(db, T - 1000);
      for (const [i, q] of quantities.entries()) {
        const accountId = ["a-first", "b-second"][i] ?? "";
        await createAccount(db, vault, { ...PAPER, id: accountId });
        await appendEvents(db, vault, [
          ev({ type: "deposit", amount: 5000, accountId, venueTime: T - 26 * HOUR }),
          buy(CID, q, 0.5, { accountId, venueTime: T - 25 * HOUR }),
        ]);
      }
    };
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      mock.timers.enable({ apis: ["Date"], now: T });
    });
    after(async () => {
      mock.timers.reset();
      await clean();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    for (const order of [
      [1000, 10],
      [10, 1000],
    ])
      void it(`every reader values each account's own quantity (${order.join(" then ")})`, async () => {
        await seed(order);
        const values = order.map((q) => (q === 1000 ? BIG : SMALL));
        // 10,000 in, 1,010 contracts bought at 0.50
        const equity = 10_000 - 505 + BIG + SMALL;

        const ex = await exposureInputs(db, "paper", T);
        assert.deepEqual(
          ex.positions.map((p) => [p.accountId, p.contracts, p.stale]),
          [
            ["a-first", order[0], false],
            ["b-second", order[1], false],
          ],
        );
        ex.positions.forEach((p, i) => {
          near(p.exitValue, values[i], `${p.accountId} exposure`);
        });
        near(ex.capital.equity, equity, "exposure equity");

        const sizing = await portfolioStateAt(db, "paper", T);
        assert.ok(sizing.ok);
        near(sizing.state.capitalUsd(), equity, "sizing capital");
        assert.deepEqual(sizing.staleMarks, []);

        const e = await getExposure(db, "paper", T);
        assert.equal(e.capital.equity, cents(equity));
        assert.equal(e.capital.inPositionsAtExit, cents(BIG + SMALL));
        const cap = e.limits.use.find((l) => l.limit === "maximum NFL exposure");
        near((cap?.limitUsd ?? 0) / equity, 0.25, "the limit as a share of true equity");

        // the P&L reads one account at a time: the exposure must agree with it
        const pnl = await getPnl(db, "paper", "all", null, T, "exit", T);
        near(
          pnl.accounts.reduce((a, x) => a + x.endEquity, 0),
          equity,
          "P&L equity",
        );
        assert.ok(pnl.accounts.every((a) => a.tieOut.ok));

        const report = await portfolioReport(db, "paper", "daily", T, T);
        report.open.forEach((o, i) => {
          assert.equal(o.mark?.quantity, o.position.quantity);
          near(o.mark.current?.exitValue, values[i], "risk report mark");
        });
        assert.equal(report.exposure.capital.equity, cents(equity));

        const positions = await getPositions(db, "paper", T);
        const md = renderPortfolio(T, [
          {
            accountType: "paper",
            balances: await getBalances(db, "paper", T),
            positions,
            marks: await marksAt(db, held(positions.positions), T),
            reconciliation: [],
          },
        ]);
        const row = (q: number) =>
          md.split("\n").find((l) => l.includes(`${GAME} | ${String(q)} |`));
        assert.match(row(1000) ?? "", /\| 396\.9505 \|/);
        assert.match(row(10) ?? "", /\| 4\.77505 \|/);

        const ctx = { db, now: T } as Parameters<typeof exposureTool.run>[1];
        const told = (await exposureTool.run({}, ctx)) as { capital: { equity: number } };
        assert.equal(told.capital.equity, cents(equity));
        const risk = JSON.stringify(await riskTool.run({}, ctx));
        assert.ok(risk.includes(String(cap?.limitUsd)), "risk_status uses the same limit");
      });

    void it("150 dollars in each of two accounts is one breach of the 2% limit, in the exposure and the risk report", async () => {
      await seed([300, 300]);
      const e = await getExposure(db, "paper", T);
      const rows = e.limits.use.filter((l) => l.limit === "maximum per position");
      assert.deepEqual(
        rows.map((l) => [l.scope, l.usedUsd, l.status, l.contracts]),
        [[CID, 300, "breached", [CID]]],
      );
      assert.ok(e.alerts.some((a) => a.title.startsWith("maximum per position")));
      const report = await portfolioReport(db, "paper", "daily", T, T);
      assert.equal(
        report.risk.breaches.filter((b) => b.limit === "maximum per position").length,
        1,
      );
      // Task 028: a preview of any contract is blocked by it
      assert.ok(
        riskPart(report.risk)?.breaches.some((b) =>
          b.startsWith(`maximum per position (${CID}): 300 of `),
        ),
      );
    });

    void it("one account holding the contract: the figures are what they were", async () => {
      await seed([1000]);
      const equity = 5000 - 500 + BIG;
      const e = await getExposure(db, "paper", T);
      assert.deepEqual(
        [e.capital.equity, e.capital.inPositionsAtExit, e.capital.inPositionsAtCost, e.stale],
        [4896.95, 396.95, 500, []],
      );
      const s = await portfolioStateAt(db, "paper", T);
      assert.ok(s.ok);
      near(s.state.capitalUsd(), equity, "sizing capital");
      const report = await portfolioReport(db, "paper", "daily", T, T);
      near(report.open.at(0)?.mark?.current?.exitValue, BIG, "risk report mark");
    });

    void it("a decision is monitored on the account its order was placed in, not the first one read", async () => {
      await seed([1000, 10]);
      const { decision } = await openDecision(
        db,
        { gameId: GAME, contractId: CID, side: "yes", origin: "position", conversationId: null },
        T,
      );
      const accountOf = async () =>
        (await monitorView(db, decision.id, T))?.position?.["accountId"];
      // no order yet: nothing says which account, so the first is shown, with its name
      assert.equal(await accountOf(), "a-first");
      const previewId = await confirmedPreview(
        db,
        {
          accountId: "b-second",
          contractId: CID,
          side: "buy",
          kind: "market",
          quantity: micro(10),
          limitPrice: null,
          tif: "IOC",
          expiresAt: null,
          links: null,
          previewId: null,
        },
        T - 25 * HOUR,
      );
      await db.insert(schema.simAccounts).values({
        accountId: "b-second",
        mode: "live_paper",
        strategy: "test",
        startingCapital: "5000",
        createdAt: new Date(T - 26 * HOUR),
      });
      await db.insert(schema.simOrders).values({
        accountId: "b-second",
        mode: "live_paper",
        venue: "polymarket",
        contractId: CID,
        side: "buy",
        kind: "market",
        quantity: "10",
        tif: "IOC",
        placedAt: new Date(T - 25 * HOUR),
        settingsVersion: 1,
        checks: {},
        previewId,
      });
      await addStep(
        db,
        decision.id,
        {
          kind: "preview",
          actor: "user",
          source: "test",
          ref: { previewId },
          summary: "preview",
          durationMs: null,
        },
        T,
      );
      assert.equal(await accountOf(), "b-second");
    });
  },
);
