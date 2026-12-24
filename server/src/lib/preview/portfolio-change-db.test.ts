/**
 * Plan B2 on stored data: the operator's preview routes with the switch
 * off and on, against a real Postgres (only when VENUE_TEST_DATABASE_URL
 * is set, under the lock the other database tests share). The clock is
 * frozen: a stored book is only current for a moment.
 */

import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import type { Server } from "node:http";
import { eq, sql } from "drizzle-orm";
import express from "express";
import type pgTypes from "pg";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const KEY = "ops-key-for-portfolio-change-0123456789abcd";
process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] = url ?? "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";
process.env["MANTUA_OPS_KEY"] = KEY;

const { env } = await import("../../env.ts");
const { db } = await import("../../db/client.ts");
const schema = await import("../../db/schema/index.ts");
const { consensusProbabilities } = await import("../../db/schema/odds-snapshots.ts");
const { tradePreviews } = await import("../../db/schema/trade-previews.ts");
const { opsPreviewRouter } = await import("../../routes/ops-preview.ts");
const { readChange, readJointRisk } = await import("../assistant/tools-portfolio.ts");
const { buy, fee } = await import("../ledger/ledger-fake.ts");
const { appendEvents, createAccount, eventsOf } = await import("../ledger/store.ts");
const { vaultFrom } = await import("../ledger/vault.ts");
const { createPaperAccount } = await import("../paper-trading/accounts.ts");
const { book, CID, heartbeat, seedContract, status, WIPE } =
  await import("../paper-trading/paper-db-fake.ts");
const { micro } = await import("../pnl/dec.ts");
const { NOT_SIMULATED_NOTE, paperChangeReport } =
  await import("../portfolio-intel/change-report.ts");
const { NO_SIGNAL_REASON } = await import("../portfolio-intel/optimizer.ts");
const { abandonPreview } = await import("./create.ts");
const { getPreview } = await import("./store.ts");
type SentPreview = import("./portfolio-change.ts").SentPreview;
type AvailableReport = import("../portfolio-intel/change-report.ts").AvailableReport;

const pg = (await import("pg")).default;
const vault = vaultFrom(Buffer.alloc(32, 41).toString("base64"));
const HOUR = 3_600_000;
const T = Date.parse("2026-11-29T15:00:00Z");
const KICKOFF = T + 48 * HOUR;
const GAME = "2026_12_MIA_BUF";
const ACCOUNT = "paper-b2";

void describe(
  "the portfolio change in the operator's preview (plan B2)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    let lock: pgTypes.PoolClient | null = null;
    let server: Server | null = null;
    let base = "";
    let now = T;
    const setSwitch = (v: "operator" | undefined) => {
      (env as { PORTFOLIO_INTEL?: string | undefined }).PORTFOLIO_INTEL = v;
    };
    const freeze = (at: number) => {
      now = at;
      mock.timers.reset();
      mock.timers.enable({ apis: ["Date"], now: at });
    };
    const clean = async () => {
      await db.execute(WIPE);
      await db
        .delete(consensusProbabilities)
        .where(eq(consensusProbabilities.canonicalGameId, GAME));
      await db.delete(schema.canonicalGames).where(eq(schema.canonicalGames.gameId, GAME));
    };
    const fresh = async (at: number) => {
      await status(db, at, "open");
      await book(db, at, [["0.49", "2000"]], [["0.50", "2000"]]);
      await heartbeat(db, at);
    };
    const call = async (path: string, body?: unknown) => {
      const r = await fetch(`${base}/api/ops/preview${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };
    const create = async (over: Record<string, unknown> = {}) => {
      const r = await call("", {
        contractId: CID,
        accountId: ACCOUNT,
        kind: "limit",
        size: 10,
        ...over,
      });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return r.body as unknown as SentPreview;
    };
    const shown = (p: SentPreview) => {
      const c = p.portfolioChange;
      assert.ok(c?.status === "available", JSON.stringify(c));
      return c;
    };
    const why = (p: SentPreview) => {
      const c = p.portfolioChange;
      assert.ok(c?.status === "unavailable", JSON.stringify(c));
      return c.reason;
    };
    const row = (c: AvailableReport, key: string) => {
      const r = c.rows.find((x) => x.key === key);
      assert.ok(r, key);
      return [r.proposed, r.current, r.noAction];
    };
    const stored = async (id: string) =>
      (await db.select().from(tradePreviews).where(eq(tradePreviews.id, id)))[0];

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await clean();
      await seedContract(db, T - 24 * HOUR);
      await db.insert(schema.canonicalGames).values({
        gameId: GAME,
        season: 2026,
        week: 12,
        seasonType: "REG",
        homeTeamKey: "nfl:BUF",
        awayTeamKey: "nfl:MIA",
        kickoffAt: new Date(KICKOFF),
        neutralSite: false,
      });
      await db.insert(consensusProbabilities).values({
        canonicalGameId: GAME,
        asOf: new Date(T - HOUR),
        kickoffAt: new Date(KICKOFF),
        provider: "the-odds-api",
        aggregateMethod: "median",
        noVigMethod: "proportional",
        homeProb: "0.6",
        awayProb: "0.4",
        bookCount: 9,
        books: [],
      });
      await fresh(T - 1000);
      await createPaperAccount(db, vault, {
        id: ACCOUNT,
        mode: "live_paper",
        strategy: "A",
        capital: micro("10000"),
        venue: "polymarket",
        at: T - 5000,
      });
      const app = express();
      app.use(express.json());
      app.use(opsPreviewRouter);
      await new Promise<void>((resolve) => {
        server = app.listen(0, () => {
          resolve();
        });
      });
      const a = server?.address();
      base = `http://127.0.0.1:${String(typeof a === "object" && a ? a.port : 0)}`;
      freeze(T);
    });
    after(async () => {
      setSwitch(undefined);
      mock.timers.reset();
      server?.close();
      await clean();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
      await (db as unknown as { $client: pgTypes.Pool }).$client.end();
    });

    void it("off: create, refresh and read send the recorded preview and nothing more", async () => {
      setSwitch(undefined);
      const p = await create();
      assert.equal("portfolioChange" in p, false);
      assert.deepEqual(p, (await stored(p.id)).preview);
      const got = await call(`/${p.id}`);
      assert.deepEqual(Object.keys(got.body).sort(), ["decisions", "preview", "validity"]);
      assert.deepEqual(got.body["preview"], p);
      const r = await call(`/${p.id}/refresh`, { size: 8 });
      assert.equal(r.status, 201);
      assert.equal("portfolioChange" in r.body, false);
    });

    void it("on: proposed, current and no action, with the ledger's parts; the record is what it is when off", async () => {
      setSwitch(undefined);
      const off = await create();
      setSwitch("operator");
      const on = await create();
      const { portfolioChange, ...rest } = on;
      const c = shown(on);
      assert.ok(portfolioChange);
      // the recorded preview: the same but for its id, and without the new field
      assert.deepEqual({ ...rest, id: "" }, { ...off, id: "" });
      const [a, b] = [await stored(off.id), await stored(on.id)];
      assert.deepEqual(b.preview, rest);
      const strip = ({ id: _i, recordedAt: _r, preview: _p, ...x }: Record<string, unknown>) => x;
      assert.deepEqual(strip(b), strip(a));
      assert.equal(on.expiresAt, T + 60_000);
      // 10 contracts at 0.50 and the fee, rounded up to the cent: all that can be lost
      const cost = c.change.addedCostUsd;
      assert.ok(cost > 5 && cost < 5.3, String(cost));
      assert.deepEqual(row(c, "cost"), [cost, 0, 0]);
      assert.deepEqual(row(c, "worst_case"), [cost, 0, 0]);
      assert.deepEqual(row(c, "bad_week"), [cost, 0, 0]);
      assert.deepEqual(row(c, "positions"), [1, 0, 0]);
      assert.deepEqual([c.ledger.equityUsd, c.accounts, c.responses], [10_000, 1, []]);
      assert.equal(c.optimizer, `Portfolio optimizer: no action. Reason: ${NO_SIGNAL_REASON}`);
    });

    void it("on: a stored preview read back carries it too, and a decided one has none", async () => {
      setSwitch("operator");
      const p = await create();
      const open = (await call(`/${p.id}`)).body["preview"] as SentPreview;
      assert.equal(shown(open).status, "available");
      const { portfolioChange: _c, ...rest } = open;
      assert.deepEqual(rest, (await getPreview(db, p.id))?.preview);
      const next = (await call(`/${p.id}/refresh`, { size: 20 })).body as unknown as SentPreview;
      assert.ok(shown(next).change.addedCostUsd > 10);
      assert.match(why((await call(`/${p.id}`)).body["preview"] as SentPreview), /already decided/);
      await abandonPreview(db, next.id, now);
      assert.match(why((await call(`/${next.id}`)).body["preview"] as SentPreview), /decided/);
    });

    void it("on: the confirmation is the recorded one and the paper order is placed as before", async () => {
      setSwitch("operator");
      const p = await create();
      const r = await call(`/${p.id}/confirm`, { ...p.confirm, acknowledgePass: true });
      assert.ok(["placed", "rejected"].includes(String(r.body["status"])), JSON.stringify(r.body));
    });

    void it("a size that is not whole, or that the book cannot fill, is unavailable with the reason", async () => {
      setSwitch("operator");
      assert.match(why(await create({ size: 10.5 })), /not a whole number of contracts/);
      assert.match(why(await create({ size: 5000 })), /cannot fill that size/);
    });

    void it("paper only: a live account changes nothing here, and a preview naming one has no figures", async () => {
      setSwitch("operator");
      const before = shown(await create());
      await createAccount(db, vault, {
        id: "live-b2",
        type: "live",
        venue: "polymarket",
        currency: "USD",
        label: "Live",
      });
      await appendEvents(db, vault, [
        buy(CID, 100, 0.5, { accountId: "live-b2", venueTime: T - 100, venueRecordId: "b2-live" }),
      ]);
      const after = shown(await create());
      assert.deepEqual([after.ledger, after.rows], [before.ledger, before.rows]);
      assert.match(why(await create({ accountId: "live-b2" })), /live-b2 is not a paper account/);
    });

    void it("holdings: the parts sum to the ledger's own events, and the tools read the same report", async () => {
      setSwitch("operator");
      const at = { accountId: ACCOUNT, venueTime: T + 2000 };
      await appendEvents(db, vault, [
        buy(CID, 200, 0.5, { ...at, venueRecordId: "b2-fill" }),
        fee(CID, "buy", -2.5, { ...at, venueRecordId: "b2-fee" }),
      ]);
      freeze(T + 5000);
      const c = shown(await create());
      const events = await eventsOf(db, ACCOUNT);
      const cash = events.reduce((a, e) => a + micro(e.amount), 0n);
      const parts = new Map(c.ledger.parts.map((x) => [x.name, micro(x.usd)]));
      assert.equal(
        [...parts.values()].reduce((a, x) => a + x, 0n),
        micro(c.ledger.equityUsd),
      );
      assert.equal(
        (parts.get("available") ?? 0n) + (parts.get("locked in resting orders") ?? 0n),
        cash,
      );
      assert.equal(parts.get("unreconciled"), 0n);
      assert.deepEqual(row(c, "cost").slice(1), [102.5, 102.5]);
      assert.equal(row(c, "worst_case")[0], Number((102.5 + c.change.addedCostUsd).toFixed(2)));

      const joint = await readJointRisk(db);
      assert.ok("figures" in joint, JSON.stringify(joint));
      const figures = joint["figures"] as { key: string; value: number | null }[];
      assert.equal(figures.find((f) => f.key === "worst_case")?.value, 102.5);
      const less = (await readChange(db, {
        add: [],
        reduce: [{ accountId: ACCOUNT, contractId: CID, contracts: 100 }],
      })) as unknown as {
        account: string;
        figures: { key: string; proposed: number; current: number }[];
      };
      assert.equal(less.account, "paper");
      const worst = less.figures.find((f) => f.key === "worst_case");
      assert.deepEqual([worst?.proposed, worst?.current], [51.25, 102.5]);
      const none = await readChange(db, {
        add: [],
        reduce: [{ accountId: "live-b2", contractId: CID, contracts: 1 }],
      });
      assert.match(String((none as { error?: string }).error), /not a held position/);
    });

    void it("no usable probability: the figures that need one are not available, and no sentence quotes them", async () => {
      setSwitch("operator");
      const undo = new Error("rolled back");
      await assert.rejects(
        db.transaction(async (t) => {
          const tx = t as unknown as typeof db;
          await tx
            .delete(consensusProbabilities)
            .where(eq(consensusProbabilities.canonicalGameId, GAME));
          const c = await paperChangeReport(tx, { add: [], reduce: [] });
          assert.ok(c.status === "available", JSON.stringify(c));
          for (const k of ["bad_week", "shortfall", "loss_chance", "expected"])
            assert.deepEqual(row(c, k), [null, null, null], k);
          assert.deepEqual(row(c, "worst_case"), [102.5, 102.5, 102.5]);
          assert.ok(c.notes.includes(NOT_SIMULATED_NOTE));
          assert.ok(c.notes.some((n) => /no market consensus is stored/.test(n)));
          assert.equal(
            c.tradeoffs.some((x) => /bad.week/i.test(x.text)),
            false,
          );
          throw undo;
        }),
        undo,
      );
    });

    void it("two paper accounts holding one contract: each is valued on its own quantity, or nothing is shown", async () => {
      const undo = new Error("rolled back");
      await assert.rejects(
        db.transaction(async (t) => {
          const tx = t as unknown as typeof db;
          await createPaperAccount(tx, vault, {
            id: "paper-b2-two",
            mode: "live_paper",
            strategy: "B",
            capital: micro("1000"),
            venue: "polymarket",
            at: T - 5000,
          });
          await appendEvents(tx, vault, [
            buy(CID, 10, 0.5, {
              accountId: "paper-b2-two",
              venueTime: T + 2000,
              venueRecordId: "b2-two",
            }),
          ]);
          const c = await paperChangeReport(tx, { add: [], reduce: [] });
          assert.ok(c.status === "unavailable", JSON.stringify(c));
          assert.match(c.reason, /not the ones the analysis used/);
          throw undo;
        }),
        undo,
      );
    });

    void it("an unknown risk state gives no figure: a stale price is unavailable, not a number", async () => {
      setSwitch("operator");
      freeze(T + 6 * HOUR);
      const p = await create();
      assert.match(why(p), /risk state is unknown/);
      assert.match(p.portfolioChange?.optimizer ?? "", /not available. Reason: .*unknown/);
      assert.equal(p.sections.length, 9, "the preview itself is still made");
    });

    void it("a preview recorded before this existed opens as it was", async () => {
      setSwitch("operator");
      const p = (
        await db.execute(sql`SELECT id, preview FROM trade_previews ORDER BY created_at LIMIT 1`)
      ).rows[0] as { id: string; preview: unknown };
      const got = (await call(`/${p.id}`)).body["preview"] as SentPreview;
      const { portfolioChange, ...rest } = got;
      assert.deepEqual(rest, p.preview);
      assert.equal(portfolioChange?.status, "unavailable");
    });
  },
);
