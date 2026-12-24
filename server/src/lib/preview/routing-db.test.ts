/**
 * Plan B3 on stored data: the simulated routing of a confirmed preview
 * through the operator's own routes, the database order log and a real
 * Postgres (only when VENUE_TEST_DATABASE_URL is set, under the lock the
 * other database tests share). The clock is frozen: a preview lives a minute.
 */

import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import express from "express";
import type pgTypes from "pg";
import type { ExecEvent, ExecLogStore, Fault } from "../external-exec-sim/index.ts";
import type { RoutingRun } from "./routing-view.ts";
import type { Preview } from "./types.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const KEY = "ops-key-for-simulated-routing-0123456789abcd";
process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] = url ?? "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";
process.env["MANTUA_OPS_KEY"] = KEY;

const { env } = await import("../../env.ts");
const { db } = await import("../../db/client.ts");
const schema = await import("../../db/schema/index.ts");
const { consensusProbabilities } = await import("../../db/schema/odds-snapshots.ts");
const { contractSpecVersions } = await import("../../db/schema/contract-spec.ts");
const { venueContracts } = await import("../../db/schema/venue-data-contracts.ts");
const { jobLeases } = await import("../../db/schema/job-leases.ts");
const { opsPreviewRouter } = await import("../../routes/ops-preview.ts");
const { readRehearsal } = await import("../assistant/tools-paper.ts");
const { databaseLog } = await import("../external-exec-sim/order-log-db.ts");
const { drizzleLeaseStore } = await import("../job-lease.ts");
const { buy } = await import("../ledger/ledger-fake.ts");
const { appendEvents } = await import("../ledger/store.ts");
const { vaultFrom } = await import("../ledger/vault.ts");
const { createPaperAccount } = await import("../paper-trading/accounts.ts");
const { book, CID, heartbeat, seedContract, status, WIPE } =
  await import("../paper-trading/paper-db-fake.ts");
const { micro } = await import("../pnl/dec.ts");
const { testWipe } = await import("../test-wipe.ts");
const { runRouting, TURN } = await import("./routing.ts");
const { insertDecision } = await import("./store.ts");

const pg = (await import("pg")).default;
const vault = vaultFrom(Buffer.alloc(32, 43).toString("base64"));
const HOUR = 3_600_000;
const T = Date.parse("2026-11-29T15:00:00Z");
const KICKOFF = T + 48 * HOUR;
const GAME = "2026_12_MIA_BUF";
const ACCOUNT = "paper-b3";
type Switch = "EXEC_SIM_ROUTING" | "MARKET_INTEL";

void describe(
  "the simulated routing of a confirmed preview (plan B3)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    let lock: pgTypes.PoolClient | null = null;
    let server: Server | null = null;
    let base = "";
    let now = T;
    const set = (k: Switch, v: "operator" | undefined) => {
      (env as Partial<Record<Switch, string | undefined>>)[k] = v;
    };
    const on = () => {
      set("EXEC_SIM_ROUTING", "operator");
      set("MARKET_INTEL", "operator");
    };
    const freeze = (at: number) => {
      now = at;
      mock.timers.reset();
      mock.timers.enable({ apis: ["Date"], now: at });
    };
    const wipeRuns = () => db.execute(testWipe(["simulated_order_events"]));
    const clean = async () => {
      await db.execute(WIPE);
      await wipeRuns();
      await db.delete(jobLeases).where(eq(jobLeases.name, TURN.name));
      await db
        .delete(consensusProbabilities)
        .where(eq(consensusProbabilities.canonicalGameId, GAME));
      await db.delete(schema.canonicalGames).where(eq(schema.canonicalGames.gameId, GAME));
    };
    /** A clean slate with one paper account of 10,000 dollars and a current book. */
    const seed = async (asks: [string, string][] = [["0.50", "2000"]]) => {
      freeze(now + HOUR);
      await clean();
      await seedContract(db, now - 24 * HOUR);
      // The table's default is the real clock, which is not the test's.
      await db.update(venueContracts).set({ firstSeenAt: new Date(now - 24 * HOUR) });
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
        asOf: new Date(now - HOUR),
        kickoffAt: new Date(KICKOFF),
        provider: "the-odds-api",
        aggregateMethod: "median",
        noVigMethod: "proportional",
        homeProb: "0.6",
        awayProb: "0.4",
        bookCount: 9,
        books: [],
      });
      await status(db, now - 1000, "open");
      await book(db, now - 1000, [["0.49", "2000"]], asks);
      await heartbeat(db, now - 1000);
      await createPaperAccount(db, vault, {
        id: ACCOUNT,
        mode: "live_paper",
        strategy: "A",
        capital: micro("10000"),
        venue: "polymarket",
        at: now - 5000,
      });
    };
    const call = async (path: string, body?: unknown, key = KEY) => {
      const r = await fetch(`${base}/api/ops/preview${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await r.text();
      return {
        status: r.status,
        text,
        body: (text.startsWith("{") ? JSON.parse(text) : {}) as Record<string, unknown>,
      };
    };
    const create = async (over: Record<string, unknown> = {}): Promise<Preview> => {
      const r = await call("", {
        contractId: CID,
        accountId: ACCOUNT,
        kind: "limit",
        limitPrice: 0.5,
        size: 10,
        ...over,
      });
      assert.equal(r.status, 201, r.text);
      return r.body as unknown as Preview;
    };
    const decide = (p: Preview, decision: "confirmed" | "abandoned" | "blocked" = "confirmed") =>
      insertDecision(db, {
        previewId: p.id,
        at: now,
        decision,
        size: p.input.size,
        limitPrice: p.input.limitPrice,
        acknowledgements: {},
        reason: "test",
      });
    /** A preview with its confirmation recorded and no paper order. */
    const confirmed = async (over: Record<string, unknown> = {}) => {
      const p = await create(over);
      await decide(p);
      return p;
    };
    const ran = async (id: string): Promise<RoutingRun> => {
      const r = await call(`/${id}/routing`, {});
      assert.equal(r.status, 200, r.text);
      return r.body["run"] as RoutingRun;
    };
    const refused = async (id: string, why: RegExp, code = 409) => {
      const r = await call(`/${id}/routing`, {});
      assert.equal(r.status, code, r.text);
      assert.match(String(r.body["error"]), why);
      assert.deepEqual(await log(id), [], "nothing is logged for a refusal");
    };
    const log = (id: string): Promise<readonly ExecEvent[]> =>
      databaseLog(`routing:${id}`).readAll();
    const of = (events: readonly ExecEvent[], type: ExecEvent["type"]) =>
      events.filter((e) => e.type === type).length;
    const rows = async (...tables: string[]) =>
      Object.fromEntries(
        await Promise.all(
          tables.map(async (t) => {
            const r = await pool.query<{ n: number; h: string | null }>(
              `SELECT count(*)::int AS n, md5(string_agg(x::text, '|' ORDER BY x::text)) AS h FROM ${t} x`,
            );
            return [t, r.rows[0]] as const;
          }),
        ),
      );

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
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
      await seed();
    });
    after(async () => {
      set("EXEC_SIM_ROUTING", undefined);
      set("MARKET_INTEL", undefined);
      mock.timers.reset();
      server?.close();
      await clean();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
      await (db as unknown as { $client: pgTypes.Pool }).$client.end();
    });

    void it("off: both paths answer the operator as an unknown one does, and nothing else changes", async () => {
      set("EXEC_SIM_ROUTING", undefined);
      set("MARKET_INTEL", "operator");
      const p = await create();
      const r = await call(`/${p.id}/confirm`, { ...p.confirm, acknowledgePass: true });
      assert.equal(r.status, 201, r.text);
      assert.deepEqual(Object.keys(r.body).sort(), ["orderId", "reasons", "status"]);
      assert.deepEqual(Object.keys((await call(`/${p.id}`)).body).sort(), [
        "decisions",
        "preview",
        "validity",
      ]);
      const same = (x: { status: number; text: string }) => [
        x.status,
        x.text.replaceAll("nothing", "routing"),
      ];
      for (const body of [undefined, {}]) {
        const r = await call(`/${p.id}/routing`, body);
        assert.equal(r.status, 404);
        assert.deepEqual(same(r), same(await call(`/${p.id}/nothing`, body)));
        // without the key every operator path is refused, this one too
        assert.equal((await call(`/${p.id}/routing`, body, "wrong")).status, 401);
      }
      assert.deepEqual(await log(p.id), []);
    });

    void it("on: one simulated order fills, is read back as stored, and touches neither the ledger nor the paper engine", async () => {
      await seed();
      on();
      const p = await create();
      assert.equal((await call(`/${p.id}`)).body["simulatedRouting"], undefined, "not confirmed");
      const c = await call(`/${p.id}/confirm`, { ...p.confirm, acknowledgePass: true });
      assert.equal(c.body["simulatedRouting"], true, c.text);
      assert.equal((await call(`/${p.id}`)).body["simulatedRouting"], true);
      assert.deepEqual((await call(`/${p.id}/routing`)).body, { run: null });
      const outside = [
        "ledger_events",
        "portfolio_accounts",
        "paper_sim_orders",
        "paper_sim_order_events",
        "paper_sim_fills",
        "pnl_records",
        "trade_previews",
        "trade_preview_decisions",
      ];
      const was = await rows(...outside);
      const run = await ran(p.id);
      assert.deepEqual(await rows(...outside), was);
      assert.deepEqual(
        [run.label, run.status, run.reason, run.requested, run.routed, run.filled],
        ["Simulation", "filled", null, 10, 10, 10],
      );
      assert.deepEqual([run.averagePrice, run.limitPrice], [0.5, 0.5]);
      assert.ok(run.feesUsd !== null && run.feesUsd > 0 && run.feesUsd < 0.3);
      assert.equal(run.totalUsd, Number((5 + run.feesUsd).toFixed(6)));
      assert.equal(run.book.snapshotId, p.sourceIds.bookSnapshotId);
      const events = await log(p.id);
      assert.deepEqual(
        [of(events, "intent"), of(events, "attempt"), of(events, "fill")],
        [1, 1, 1],
      );
      // again, read back, and to the assistant once its sources are cleared: the same run, no new row
      assert.deepEqual(await ran(p.id), run);
      assert.deepEqual((await call(`/${p.id}/routing`)).body["run"], run);
      const told = (await readRehearsal(db, p.id)) as { label: string; run: { filled: number } };
      assert.deepEqual([told.label, told.run.filled], ["Simulation", 10]);
      set("MARKET_INTEL", undefined);
      freeze(now + 24 * HOUR);
      assert.deepEqual(await ran(p.id), run, "a stored run is given whatever has changed since");
      assert.deepEqual(await log(p.id), events);
    });

    void it("refuses what the preview's own rules refuse, and says what is missing; nothing is logged", async () => {
      await seed();
      on();
      const p = await create();
      assert.equal((await call(`/${p.id}/routing`, {}, "wrong")).status, 401);
      assert.equal((await call(`/${p.id}/routing`, undefined, "wrong")).status, 401);
      await refused("pv-none", /unknown trade preview/, 404);
      assert.equal((await call("/pv-none/routing")).status, 404);
      await refused(p.id, /was not confirmed/);
      await decide(p, "abandoned");
      await decide(p);
      await refused(p.id, /already abandoned/);
      const half = await confirmed({ size: 10.5 });
      await refused(half.id, /only whole contracts/);
      const q = await confirmed();
      set("MARKET_INTEL", undefined);
      await refused(q.id, /market intelligence switch is off/);
      set("MARKET_INTEL", "operator");
      await db.update(contractSpecVersions).set({ reviewStatus: "changed_review" });
      await refused(q.id, /rules changed and await the owner's review/);
      await db.update(contractSpecVersions).set({ reviewStatus: "initial" });
      await status(db, now, "paused");
      await refused(q.id, /not current: .*paused/);
      await status(db, now, "open");
      freeze(q.expiresAt);
      await refused(q.id, /has expired/);
    });

    void it("fills what the recorded book holds, not a later one, and says what is left", async () => {
      await seed([
        ["0.50", "6.9"],
        ["0.51", "3"],
        ["0.60", "500"],
      ]);
      on();
      const p = await confirmed({ limitPrice: 0.55, size: 20 });
      await book(db, now, [["0.49", "2000"]], [["0.50", "2000"]]);
      const run = await ran(p.id);
      assert.deepEqual([run.status, run.requested, run.filled], ["partly_filled", 20, 9]);
      assert.deepEqual(
        run.fills.map((f) => [f.price, f.contracts]),
        [
          [0.5, 6],
          [0.51, 3],
        ],
      );
      const none = await confirmed({ limitPrice: 0.4 });
      const r = await ran(none.id);
      assert.deepEqual([r.status, r.filled, r.averagePrice], ["not_routed", 0, null]);
      assert.match(r.reason ?? "", /no level is inside the price limit/);
      assert.deepEqual(await ran(none.id), r);
      assert.equal((await log(none.id)).length, 1);
    });

    void it("the same request many times at once gives one order and one answer", async () => {
      await seed();
      on();
      const p = await confirmed();
      const all = await Promise.all(Array.from({ length: 6 }, () => ran(p.id)));
      for (const r of all) assert.deepEqual(r, all[0]);
      assert.equal(all[0]?.filled, 10);
      const events = await log(p.id);
      assert.deepEqual([of(events, "intent"), of(events, "fill")], [1, 1]);
    });

    void it("two runs cannot use one room under a limit, at once or one after the other", async () => {
      // 2% of 10,000 dollars a position: 300 contracts at 0.50 fit once, not twice
      await seed();
      on();
      const two = [await confirmed({ size: 300 }), await confirmed({ size: 300 })];
      const got = await Promise.all(two.map((p) => ran(p.id)));
      assert.deepEqual(got.map((r) => r.status).sort(), ["filled", "not_routed"]);
      const lost = got.find((r) => r.status === "not_routed");
      assert.match(lost?.reason ?? "", /maximum per position/);
      const third = await ran((await confirmed({ size: 300 })).id);
      assert.match(third.reason ?? "", /maximum per position/);
      // what is left of the room can still be used
      assert.equal((await ran((await confirmed({ size: 50 })).id)).status, "filled");
    });

    void it("a paper order of another preview that has not filled counts, and its own run beside it only once", async () => {
      await seed();
      on();
      const a = await create({ size: 200 });
      const c = await call(`/${a.id}/confirm`, { ...a.confirm, acknowledgePass: true });
      assert.equal(c.body["status"], "placed", c.text);
      // its own paper order does not stand in its way
      assert.equal((await ran(a.id)).status, "filled");
      // 200 held once, not twice: 150 more fit, 250 do not
      const b = await ran((await confirmed({ size: 250 })).id);
      assert.match(b.reason ?? "", /maximum per position/);
      assert.equal((await ran((await confirmed({ size: 150 })).id)).status, "filled");
    });

    void it("a process that dies at any write is finished by the next call: one order, the same fills", async () => {
      await seed([
        ["0.49", "4"],
        ["0.50", "2000"],
      ]);
      on();
      const whole = await ran((await confirmed()).id);
      const strip = (r: RoutingRun) => ({ ...r, previewId: "", at: 0, book: null });
      let crashes = 0;
      let survived = false;
      for (let n = 0; !survived; n++)
        for (const kept of [false, true]) {
          const p = await confirmed();
          let writes = 0;
          const proc = { dead: false };
          const dying = (l: ExecLogStore): ExecLogStore => {
            const live = async <R>(f: () => Promise<R>): Promise<R> => {
              if (proc.dead) throw new Error("the process is gone");
              return f();
            };
            return {
              ...l,
              append: (e, after, ticket) =>
                live(async () => {
                  if (writes++ === n) {
                    if (kept) await l.append(e, after, ticket);
                    proc.dead = true;
                    throw new Error("the process is gone");
                  }
                  await l.append(e, after, ticket);
                }),
              wrote: (after, ticket) => live(() => l.wrote(after, ticket)),
              readAll: () => live(() => l.readAll()),
            };
          };
          const first = await runRouting(db, p.id, true, { log: dying }).catch(() => null);
          if (!proc.dead) {
            // More writes than a run has: every one has been tried.
            assert.equal(first?.status, "ran");
            survived = true;
            break;
          }
          crashes += 1;
          const left = await log(p.id);
          const at = now;
          // The next call comes after the preview's end: only what was already sent goes on.
          if (kept) freeze(p.expiresAt + 1);
          const r = await runRouting(db, p.id, true);
          if (of(left, "attempt") > 0 || (!kept && of(left, "intent") > 0)) {
            assert.ok(r.status === "ran", JSON.stringify(r));
            assert.deepEqual(strip(r.run), strip(whole), `write ${String(n)}`);
          } else if (of(left, "intent") > 0) {
            assert.ok(r.status === "ran" && r.run.status === "not_filled", JSON.stringify(r));
            assert.match(r.run.reason ?? "", /expired/);
          } else if (kept) assert.ok(r.status === "refused" && /expired/.test(r.reason));
          else assert.ok(r.status === "ran" && r.run.filled === 10);
          const events = await log(p.id);
          assert.ok(of(events, "intent") <= 1 && of(events, "fill") <= 2);
          freeze(at);
          // Room under the limits for the next one.
          await wipeRuns();
        }
      assert.ok(crashes >= 12, `${String(crashes)} crashes`);
    });

    void it("a venue that times out, repeats itself, lands late or fills in part gives one order", async () => {
      on();
      const cases: [string, readonly Fault[], number][] = [
        ["timeout, applied", [{ op: "submit", kind: "timeout", applied: true }], 10],
        ["timeout, lost", [{ op: "submit", kind: "timeout", applied: false }], 10],
        ["outage", [{ op: "submit", kind: "outage" }], 10],
        ["twice", [{ op: "submit", kind: "duplicate_ack" }], 10],
        ["lands late", [{ op: "submit", kind: "delayed_apply", afterCalls: 2 }], 10],
        ["in part", [{ op: "submit", kind: "partial_fill", maxQty: 4n }], 4],
        [
          "cannot be asked",
          [
            { op: "submit", kind: "timeout", applied: true },
            { op: "findOrders", kind: "outage" },
            { op: "findOrders", kind: "outage" },
          ],
          10,
        ],
        [
          "feed down",
          [
            { op: "listEvents", kind: "pass" },
            { op: "listEvents", kind: "outage" },
          ],
          10,
        ],
      ];
      for (const [what, faults, filled] of cases) {
        await seed();
        const p = await confirmed();
        let made = 0;
        const r = await runRouting(db, p.id, true, {
          venue: (v) => {
            if (made++ === 0) v.inject(...faults);
          },
        });
        assert.ok(r.status === "ran", `${what}: ${JSON.stringify(r)}`);
        assert.equal(r.run.filled, filled, what);
        const events = await log(p.id);
        assert.deepEqual([of(events, "intent"), of(events, "fill")], [1, 1], what);
      }
    });

    void it("a write whose answer is lost is not written again, and a log that never answers does not hold the call", async () => {
      await seed();
      on();
      const p = await confirmed();
      let lost = 0;
      const r = await runRouting(db, p.id, true, {
        log: (l) => ({
          ...l,
          append: async (e, after, ticket) => {
            await l.append(e, after, ticket);
            lost += 1;
            throw new Error("no answer");
          },
        }),
      });
      assert.ok(r.status === "ran" && r.run.filled === 10 && lost > 3);
      assert.equal(of(await log(p.id), "intent"), 1);
      const q = await confirmed();
      const t0 = performance.now();
      const hung = await runRouting(db, q.id, true, {
        limitMs: 50,
        log: (l) => ({ ...l, append: () => new Promise(() => undefined) }),
      });
      assert.equal(hung.status, "busy");
      assert.ok(performance.now() - t0 < 5_000);
      // That call still has the turn. It ends with its lease, and the next preview is served.
      freeze(now + TURN.ttlMs + 1);
      await status(db, now - 1, "open");
      await book(db, now - 1, [["0.49", "2000"]], [["0.50", "2000"]]);
      await heartbeat(db, now - 1);
      assert.equal((await ran((await confirmed()).id)).status, "filled");
    });

    void it("while another run is being decided the answer is to try again, and nothing is logged", async () => {
      await seed();
      on();
      const p = await confirmed();
      const lease = drizzleLeaseStore(db);
      assert.ok(await lease.acquire(TURN.name, "other", new Date(now), TURN.ttlMs));
      await refused(p.id, /another simulated run is being decided/, 503);
      await lease.release(TURN.name, "other");
      assert.equal((await ran(p.id)).status, "filled");
    });

    void it("the loss limits stop a run, and an unknown risk state does too", async () => {
      await seed();
      on();
      const p = await confirmed();
      const at = { accountId: ACCOUNT, venueTime: now - 3000 };
      await appendEvents(db, vault, [buy(CID, 4000, 0.9, { ...at, venueRecordId: "b3-loss" })]);
      await refused(p.id, /the risk policy stops new trades|risk state is unknown/);
    });
  },
);
