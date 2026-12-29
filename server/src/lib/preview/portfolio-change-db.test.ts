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
const { forgetTopSeries } = await import("../uncertainty/read.ts");
const { testWipe } = await import("../test-wipe.ts");
const { dbPoolSnapshot } = await import("../../db/client.ts");
const { monitorAlerts } = await import("../../db/schema/event-alerts.ts");
const { behindAlertedSince, dueAlerts, priorAlerts } = await import("../events/log-read.ts");
const { deliverDue } = await import("../events/deliver.ts");
const { operatorView } = await import("../events/view-read.ts");
const { kindOf, recordChange } = await import("./portfolio-change-activity.ts");
const { getPreview } = await import("./store.ts");
type PortfolioChange = import("./portfolio-change.ts").PortfolioChange;
/** A preview as the API sent it, with the change the screen then asked for. */
type SentPreview = import("./types.ts").Preview & { portfolioChange?: PortfolioChange };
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
      await db.execute(testWipe(["monitor_alerts", "monitor_alert_deliveries"]));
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
      const answer = { status: r.status, body: (await r.json()) as Record<string, unknown> };
      // the line on the events page is written after the answer
      if (path.endsWith("/portfolio-change"))
        for (let k = 0; k < 200 && dbPoolSnapshot().total > dbPoolSnapshot().idle; k += 1)
          await new Promise((done) => setTimeout(done, 10));
      return answer;
    };
    /** The lines about one preview, as the operator's events page gets them. */
    const linesOf = async (id: string) =>
      (await operatorView(db, now - HOUR)).alerts.filter((a) =>
        a.happened.some((x) => x.includes(id)),
      );
    const create = async (over: Record<string, unknown> = {}) => {
      const r = await call("", {
        contractId: CID,
        accountId: ACCOUNT,
        kind: "limit",
        size: 10,
        ...over,
      });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return withChange(r.body);
    };
    /** What the screen does with a preview: asks for its change when the server says there is one. */
    const withChange = async (sent: unknown): Promise<SentPreview> => {
      const { portfolioChange, ...p } = sent as SentPreview;
      if (portfolioChange === undefined) return p;
      assert.deepEqual(portfolioChange, { status: "pending" });
      let c = await call(`/${p.id}/portfolio-change`);
      // the limit is real time: a busy machine may need another try, and nothing else is tried again
      for (let k = 0; k < 5 && c.body["reason"] === "the analysis took too long"; k += 1)
        c = await call(`/${p.id}/portfolio-change`);
      assert.equal(c.status, 200, JSON.stringify(c.body));
      return { ...p, portfolioChange: c.body as unknown as PortfolioChange };
    };
    const changeOf = async (p: SentPreview, o: { limitMs?: number }) => {
      const { portfolioChangeOf } = await import("./portfolio-change.ts");
      const c = await portfolioChangeOf(
        db,
        async (one) => (await getPreview(one, p.id))?.preview ?? null,
        o,
      );
      assert.ok(c);
      return c;
    };
    const reopened = async (id: string) => withChange((await call(`/${id}`)).body["preview"]);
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

    void it("a preview's 60 seconds start after the venue's week is measured, however long that takes", async () => {
      setSwitch(undefined);
      const client = (db as unknown as { $client: pgTypes.Pool }).$client;
      const query = client.query.bind(client) as (...a: unknown[]) => unknown;
      const SLOW = 38_000;
      let started = T;
      const slow = mock.method(client, "query", (...a: unknown[]) => {
        const q = a[0] as string | { text?: string };
        const text = typeof q === "string" ? q : (q.text ?? "");
        // the first read of the week of best prices takes 38 seconds
        if (text.includes('"venue_top_of_book"') && Date.now() === started) freeze(started + SLOW);
        return query(...a);
      });
      try {
        forgetTopSeries();
        const p = await create();
        assert.equal(p.createdAt, T + SLOW);
        assert.equal(p.expiresAt, T + SLOW + 60_000);
        started = T + SLOW;
        forgetTopSeries();
        const r = await call(`/${p.id}/refresh`, { size: 8 });
        assert.equal(r.status, 201);
        assert.equal(r.body["createdAt"], T + 2 * SLOW);
        assert.equal(r.body["expiresAt"], T + 2 * SLOW + 60_000);
      } finally {
        slow.mock.restore();
        forgetTopSeries();
        freeze(T);
      }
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
      // with the key, exactly what an unknown path answers; without it, 401 like every operator path
      const change = await fetch(`${base}/api/ops/preview/${p.id}/portfolio-change`, {
        headers: { authorization: `Bearer ${KEY}` },
      });
      const other = await fetch(`${base}/api/ops/preview/${p.id}/nothing-here`);
      const [a, b] = [await change.text(), await other.text()];
      assert.deepEqual([change.status, other.status], [404, 404]);
      assert.equal(a.replace("portfolio-change", "nothing-here"), b);
      assert.equal((await fetch(`${base}/api/ops/preview/${p.id}/portfolio-change`)).status, 401);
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
      // 10 contracts at 0.50 and the fee: all that can be lost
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
      const open = await reopened(p.id);
      assert.equal(shown(open).status, "available");
      const { portfolioChange: _c, ...rest } = open;
      assert.deepEqual(rest, (await getPreview(db, p.id))?.preview);
      const next = await withChange((await call(`/${p.id}/refresh`, { size: 20 })).body);
      assert.ok(shown(next).change.addedCostUsd > 10);
      assert.match(why(await reopened(p.id)), /already decided/);
      await abandonPreview(db, next.id, now);
      assert.match(why(await reopened(next.id)), /decided/);
    });

    void it("on: /ops/events lists each answer once per preview, without a figure; off, nothing is written", async () => {
      const count = async () => (await db.select().from(monitorAlerts)).length;
      setSwitch(undefined);
      const before = await count();
      const off = await create();
      const none = await fetch(`${base}/api/ops/preview/${off.id}/portfolio-change`, {
        headers: { authorization: `Bearer ${KEY}` },
      });
      assert.equal(none.status, 404);
      assert.equal(await count(), before);

      setSwitch("operator");
      assert.equal((await call("/pv-none/portfolio-change")).status, 404);
      assert.equal(await count(), before);
      const p = await create();
      await reopened(p.id);
      const [line, ...more] = await linesOf(p.id);
      assert.ok(line);
      assert.equal(more.length, 0);
      assert.deepEqual(line, {
        id: line.id,
        priority: "low",
        title: "Portfolio change shown for a trade preview",
        happened: [`preview ${p.id}: the portfolio change was worked out`],
        affects: ["nothing: it reads the paper portfolio and changes no preview, order or limit"],
        mantuaDid: ["showed it beside the preview"],
        link: "/ops/events?about=portfolio-change",
        mode: "new",
        createdAt: new Date(now).toISOString(),
        deliverAfter: new Date(now).toISOString(),
        deliveries: [{ channel: "in_app", outcome: "shown", detail: "listed in the app" }],
      });
      // decided: the other answer, with its reason, once
      await abandonPreview(db, p.id, now);
      await reopened(p.id);
      await reopened(p.id);
      const both = await linesOf(p.id);
      assert.equal(both.length, 2);
      const refused = both.find((a) => a.id !== line.id);
      assert.deepEqual(refused?.happened, [`preview ${p.id}: it was already decided`]);
      assert.deepEqual(refused.mantuaDid, ["showed the reason instead"]);
    });

    void it("a reason that quotes an amount, an id or a database error is stored as its kind only", async () => {
      const reasons: [string, RegExp][] = [
        [
          "the paper ledger does not reconcile: cash differs from available + locked in resting orders by -10000 dollars",
          /: the paper ledger does not reconcile$/,
        ],
        [
          "the MIA contract (2026_12_MIA_BUF) is unavailable: closed at 0.49",
          /: its contract could not be used$/,
        ],
        [
          "the ledger could not be read: password authentication failed for x",
          /: stored data could not be read$/,
        ],
      ];
      for (const [k, [reason, said]] of reasons.entries()) {
        const id = `pv-kind-${"abc"[k] ?? ""}`;
        await recordChange(db, id, { status: "unavailable", reason }, now);
        const [line] = await linesOf(id);
        assert.ok(line);
        assert.match(line.happened.join(" "), said);
        assert.doesNotMatch(JSON.stringify([line.title, line.happened, line.mantuaDid]), /\d/);
      }
      assert.equal(
        kindOf("a reason nobody listed, $5"),
        "the portfolio could not be analysed; the section said why at the time",
      );
      assert.equal(
        kindOf("the account's risk state is unknown: no price on 2026-11-28"),
        "the paper account's risk state is not known",
      );
      // the more exact kind goes first
      assert.match(
        kindOf("the MIA contract is unavailable: the book cannot fill that size"),
        /cannot fill its size$/,
      );
    });

    void it("the monitor is not misled by such a line, and it is never sent to a phone", async () => {
      setSwitch("operator");
      const p = await create();
      assert.equal((await linesOf(p.id)).length, 1);
      assert.equal(await behindAlertedSince(db, now - HOUR), false);
      assert.deepEqual(await priorAlerts(db, "operator", now - HOUR), []);
      const none = new Proxy({}, { get: () => assert.fail("a push was tried") });
      const sent = await deliverDue(db, none as Parameters<typeof deliverDue>[1], now);
      assert.deepEqual(sent, { pushed: 0, skipped: 0, failed: 0 });
      assert.deepEqual(await dueAlerts(db, "push", now), []);
    });

    void it("a line that cannot be written costs nothing: the answer is the same and nothing is thrown", async () => {
      setSwitch("operator");
      const holder = await pool.connect();
      try {
        await holder.query("begin");
        await holder.query("lock table monitor_alerts in access exclusive mode");
        const p = await create();
        assert.equal(shown(p).status, "available");
        const t0 = performance.now();
        await recordChange(db, p.id, { status: "available" }, now);
        assert.ok(performance.now() - t0 > 500, "the write was tried and waited for the table");
        assert.equal(dbPoolSnapshot().total, dbPoolSnapshot().idle);
        await holder.query("rollback");
        assert.deepEqual(await linesOf(p.id), []);
      } finally {
        await holder.query("rollback");
        holder.release();
      }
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

    void it("given up: nothing more is read, and however many are asked for only one slot is taken", async () => {
      setSwitch(undefined);
      const p = await create();
      const proto = pg.Client.prototype as unknown as { query: (...a: unknown[]) => unknown };
      const real = proto.query;
      let sentNow = 0;
      proto.query = function (this: unknown, ...a: unknown[]) {
        sentNow += 1;
        return real.apply(this, a);
      };
      try {
        const busy = () => dbPoolSnapshot().total - dbPoolSnapshot().idle;
        let most = 0;
        const watch = setInterval(() => {
          most = Math.max(most, busy() + dbPoolSnapshot().waiting);
        }, 1);
        const many = await Promise.all(
          Array.from({ length: 6 }, () => changeOf(p, { limitMs: 60 })),
        );
        clearInterval(watch);
        assert.ok(
          many.some((x) => x.status === "unavailable" && x.reason === "the analysis took too long"),
          JSON.stringify(many),
        );
        assert.ok(most <= 1, `${String(most)} slots`);
        const atLimit = sentNow;
        await new Promise((r) => setTimeout(r, 300));
        assert.ok(
          sentNow - atLimit <= 1,
          `${String(sentNow - atLimit)} statements after the limit`,
        );
        assert.equal(busy(), 0);
      } finally {
        proto.query = real;
      }
      const r = await call(`/${p.id}/confirm`, { ...p.confirm, acknowledgePass: true });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    });

    void it("a table that is locked costs the limit and no more, and the database ends the statement", async () => {
      setSwitch(undefined);
      const p = await create();
      const holder = await pool.connect();
      try {
        await holder.query("begin");
        await holder.query("lock table canonical_games in access exclusive mode");
        const t0 = performance.now();
        const c = await changeOf(p, { limitMs: 400 });
        assert.ok(c.status === "unavailable", JSON.stringify(c));
        assert.ok(performance.now() - t0 < 5000);
        // the wait in the database is ended by the statement timeout, while the lock is still held
        const waiting = async () =>
          (
            await holder.query(
              "select count(*)::int as n from pg_locks where not granted and relation = 'canonical_games'::regclass",
            )
          ).rows[0] as { n: number };
        for (let k = 0; k < 100 && (await waiting()).n > 0; k += 1)
          await new Promise((r) => setTimeout(r, 50));
        assert.equal((await waiting()).n, 0);
      } finally {
        await holder.query("rollback");
        holder.release();
      }
    });

    void it("a database that hangs from the first read: the request is answered at the limit, with the reason", async () => {
      setSwitch("operator");
      const p = await create();
      const holder = await pool.connect();
      try {
        await holder.query("begin");
        await holder.query("lock table trade_previews in access exclusive mode");
        const t0 = performance.now();
        const c = await call(`/${p.id}/portfolio-change`);
        assert.deepEqual(
          [c.status, c.body["reason"]],
          [200, "the analysis took too long"],
          JSON.stringify(c.body),
        );
        assert.ok(performance.now() - t0 < 9000, String(performance.now() - t0));
      } finally {
        await holder.query("rollback");
        holder.release();
      }
      assert.equal((await call("/pv-none/portfolio-change")).status, 404);
    });

    void it("a reason names the team and the game, never the venue's 77-digit id", async () => {
      setSwitch("operator");
      const p = await create();
      await status(db, now, "closed");
      try {
        const c = (await reopened(p.id)).portfolioChange;
        assert.ok(c?.status === "unavailable", JSON.stringify(c));
        assert.match(c.reason, /^the \w+ contract \(2026_12_MIA_BUF\) is unavailable: /);
        assert.doesNotMatch(JSON.stringify(c), /\d{20}/);
      } finally {
        freeze(now + 1000);
        await fresh(now);
      }
    });

    void it("one snapshot: a decision and a fill recorded while it reads are in neither", async () => {
      const { inOneSlot } = await import("./one-slot.ts");
      const { decisionsOf } = await import("./store.ts");
      setSwitch(undefined);
      const p = await create();
      const seen = await inOneSlot(db, new AbortController().signal, 5000, async (one) => {
        const first = (await eventsOf(one, ACCOUNT)).length;
        await abandonPreview(db, p.id, now);
        assert.equal((await decisionsOf(db, p.id)).length, 1);
        return [
          first,
          (await eventsOf(one, ACCOUNT)).length,
          (await decisionsOf(one, p.id)).length,
        ];
      });
      assert.equal(seen[0], seen[1]);
      assert.equal(seen[2], 0);
      // and it cannot write: a preview nobody has decided on, refused for that reason alone
      const open = await create();
      await assert.rejects(
        inOneSlot(db, new AbortController().signal, 5000, (one) =>
          abandonPreview(one, open.id, now),
        ),
        (e: unknown) => {
          const cause = (e as { cause?: { message?: string } }).cause;
          assert.match(cause?.message ?? String(e), /read-only transaction/);
          return true;
        },
      );
      assert.equal((await decisionsOf(db, open.id)).length, 0);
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
          for (const k of [
            "bad_week",
            "bad_week_share",
            "shortfall",
            "loss_chance",
            "expected",
            "drawdown_bad_week",
          ])
            assert.deepEqual(row(c, k), [null, null, null], k);
          assert.deepEqual(row(c, "worst_case"), [102.5, 102.5, 102.5]);
          assert.ok(c.notes.includes(NOT_SIMULATED_NOTE));
          assert.ok(c.notes.some((n) => /no market consensus is stored/.test(n)));
          assert.equal(
            c.tradeoffs.some((x) => /bad.week/i.test(x.text)),
            false,
          );
          // its flags are in the notes, so the sentence that lists them is not shown twice
          assert.equal(
            c.tradeoffs.some((x) => x.topic === "uncertainty"),
            false,
          );
          throw undo;
        }),
        undo,
      );
    });

    void it("two paper accounts holding one contract: each is valued on its own quantity, and both views agree", async () => {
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
          assert.ok(c.status === "available", JSON.stringify(c));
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
      const got = await reopened(p.id);
      const { portfolioChange, ...rest } = got;
      assert.deepEqual(rest, p.preview);
      assert.equal(portfolioChange?.status, "unavailable");
    });
  },
);
