/**
 * Plan B3 on stored data: what a simulated run is decided against. What
 * counts and what does not, the limits and the cash, and what is refused,
 * by name (`routing-db-fake.ts`).
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { sql } from "drizzle-orm";
import type { ExecEvent } from "../external-exec-sim/index.ts";
import type { RoutingRun } from "./routing-view.ts";

const F = await import("./routing-db-fake.ts");
const { db } = await import("../../db/client.ts");
const { databaseLog } = await import("../external-exec-sim/order-log-db.ts");
const { buy } = await import("../ledger/ledger-fake.ts");
const { portfolioStateAt } = await import("../ledger/state-read.ts");
const { appendEvents } = await import("../ledger/store.ts");
const { MAX_STALE_MS } = await import("../market-intel/compare.ts");
const { createPaperAccount, resetPaperAccount } = await import("../paper-trading/accounts.ts");
const { ARCHIVED } = await import("../paper-trading/types.ts");
const { book, CID, heartbeat, settle, status } = await import("../paper-trading/paper-db-fake.ts");
const { micro } = await import("../pnl/dec.ts");
const { runRouting, TURN } = await import("./routing.ts");
const { CID2, HOUR, T, vault } = F;

void describe("what a simulated run is decided against (plan B3)", { skip: F.SKIP }, () => {
  const bench = F.routingBench(["EXEC_SIM_ROUTING", "MARKET_INTEL"]);
  const {
    pool,
    on,
    freeze,
    wipeRuns,
    seed,
    seedSecond,
    force,
    create,
    decide,
    stored,
    ran,
    refused,
    log,
    of,
    clock,
    account,
    placed,
    fillState,
    post,
    heldOf,
  } = bench;
  before(bench.start);
  after(bench.stop);

  void it("a paper order that has filled counts before the ledger shows it, and once when it does", async () => {
    await seed();
    on();
    const a = await placed({ size: 380 });
    // its own run stands for the same purchase, before and after
    assert.equal((await ran(a.p.id)).status, "filled");
    const b = await stored({ size: 380 });
    await fillState(a.orderId);
    assert.equal(heldOf(await account()), 380);
    const r = await ran(b.id);
    assert.equal(r.status, "not_routed");
    assert.match(r.reason ?? "", /maximum per position/);
    await post(a.orderId);
    assert.equal(heldOf(await account()), 380);
  });

  void it("a refusal says when the preview's own paper order has filled and is counted", async () => {
    await seed();
    on();
    const a = await placed({ size: 250 });
    await fillState(a.orderId);
    await post(a.orderId);
    const r = await ran(a.p.id);
    assert.equal(r.status, "not_routed");
    assert.match(
      r.reason ?? "",
      /maximum per position .*the paper order of this preview has already filled 250 contracts, and they are counted/,
    );
    // the team, not the contract's 77 digits
    assert.doesNotMatch(r.reason ?? "", /\d{20}/);
    assert.match(r.reason ?? "", /\((?:Bills|Dolphins)\)/);
  });

  void it("the policy's limits are shares of equity as in the preview, and free cash bounds the spend apart", async () => {
    await seed();
    await seedSecond();
    on();
    assert.equal((await ran((await stored({ contractId: CID2, size: 380 })).id)).filled, 380);
    // 197 dollars of a limit of 200: less than 2% of what is free by now, 9,805
    const p = await create({ size: 385 });
    assert.deepEqual(p.blocked, []);
    await decide(p);
    const r = await ran(p.id);
    assert.deepEqual([r.status, r.reason, r.filled], ["filled", null, 385]);
    const a = await account();
    assert.equal(a.equityMicro, 10_000_000_000n);
    const spent = 10_000 - Number(a.freeMicro) / 1e6;
    assert.ok(spent > 382 && spent < 400, String(spent));
  });

  void it("no run spends more than its own paper account holds", async () => {
    await seed();
    on();
    await createPaperAccount(db, vault, {
      id: "paper-small",
      mode: "live_paper",
      strategy: "A",
      capital: micro("20"),
      venue: "polymarket",
      at: clock.now - 5000,
    });
    const r = await ran((await stored({ accountId: "paper-small", size: 100 })).id);
    assert.equal(r.status, "partly_filled");
    assert.ok(r.totalUsd !== null && r.totalUsd <= 20 && r.totalUsd > 19, String(r.totalUsd));
    // what a run spent is gone from the account it was spent from, though the others have plenty
    await wipeRuns();
    const first = await ran((await stored({ accountId: "paper-small", size: 20 })).id);
    assert.equal(first.filled, 20);
    const next = await ran((await stored({ accountId: "paper-small", size: 100 })).id);
    const both = (first.totalUsd ?? NaN) + (next.totalUsd ?? NaN);
    assert.ok(next.filled > 0 && both <= 20, String(both));
  });

  void it("a preview of an account that was reset since is refused, with the paper checks' reason", async () => {
    await seed();
    on();
    const p = await stored();
    await resetPaperAccount(db, vault, F.ACCOUNT, {
      newId: "paper-b3-next",
      at: clock.now,
      note: "test",
    });
    await refused(p.id, new RegExp(ARCHIVED.replace(/[()]/g, "\\$&")));
  });

  /** The account of 10,000 is replaced by another of 10,000. */
  const NEXT = "paper-b3-next";
  const reset = () =>
    resetPaperAccount(db, vault, F.ACCOUNT, {
      newId: NEXT,
      at: clock.now,
      note: "test",
      capital: micro("10000"),
    });
  /** The new account has all its cash, and a run is given what the preview's own check is. */
  const asInThePreview = async (held: number) => {
    const a = await account(NEXT);
    assert.deepEqual([a.equityMicro, a.freeMicro], [10_000_000_000n, 10_000_000_000n]);
    assert.equal(a.exposure.capital.available, 10_000);
    const s = await portfolioStateAt(db, "paper", clock.now);
    assert.ok(s.ok);
    assert.deepEqual([s.state.capitalUsd(), s.state.availableUsd()], [10_000, 10_000]);
    const contracts = s.state.positions().reduce((n, p) => n + p.contracts, 0);
    assert.deepEqual([heldOf(a), contracts], [held, held]);
  };
  /** The preview's own check and the run refuse a size for the same limit, or both let it through. */
  const sameVerdict = async (contractId: string, size: number, fits: boolean) => {
    const p = await create({ accountId: NEXT, contractId, size });
    const r = await ran((await stored({ accountId: NEXT, contractId, size })).id);
    const why = p.blocked.join("; ");
    if (fits) {
      assert.deepEqual([why, r.status, r.filled], ["", "filled", size]);
      return;
    }
    assert.match(why, /maximum per position/);
    assert.equal(r.status, "not_routed");
    assert.match(r.reason ?? "", /maximum per position/);
  };

  void it("after a reset the limits are shares of the new account's 10,000, not of 20,000", async () => {
    await seed();
    on();
    await reset();
    await asInThePreview(0);
    // about 256 dollars: over 2% of 10,000, under 2% of 20,000
    await sameVerdict(CID, 500, false);
    await sameVerdict(CID, 380, true);
  });

  void it("what an archived account holds uses up the limits, and none of the new account's cash", async () => {
    await seed();
    await seedSecond();
    on();
    const { orderId } = await placed({ size: 380 });
    await fillState(orderId);
    await post(orderId);
    await reset();
    await asInThePreview(380);
    await sameVerdict(CID, 100, false);
    await sameVerdict(CID2, 100, true);
  });

  void it("an archived account's order that can still fill uses up the limits, and none of the new account's cash", async () => {
    await seed();
    await seedSecond();
    on();
    await placed({ size: 380 });
    await reset();
    await asInThePreview(380);
    await sameVerdict(CID, 100, false);
    await sameVerdict(CID2, 100, true);
  });

  void it("so does a simulated run of an archived account; one whose account is not known takes cash as well", async () => {
    await seed();
    on();
    const p = await stored({ size: 380 });
    assert.equal((await ran(p.id)).filled, 380);
    await reset();
    const a = await account(NEXT);
    assert.deepEqual([heldOf(a), a.freeMicro], [380, 10_000_000_000n]);
    assert.equal(a.exposure.capital.available, 10_000);
    const next = await ran((await stored({ accountId: NEXT, size: 100 })).id);
    assert.match(next.reason ?? "", /maximum per position/);
    await force(
      "simulated_order_events",
      `UPDATE simulated_order_events SET run_id = 'routing:pv-gone' WHERE run_id = 'routing:${p.id}'`,
    );
    const b = await account(NEXT);
    assert.equal(heldOf(b), 380);
    assert.ok(b.freeMicro < 9_811_000_000n && b.freeMicro > 9_790_000_000n, String(b.freeMicro));
    assert.ok(b.exposure.capital.available < 9_811, String(b.exposure.capital.available));
  });

  void it("a fill saved while the account is read counts once: the orders and the ledger are of one moment", async () => {
    await seed();
    on();
    const { orderId } = await placed({ size: 300 });
    const reading = await db.transaction(async (t) => {
      const tx = t as unknown as typeof db;
      // The first table read after the orders: the reader stops there until this is saved.
      await tx.execute(sql`LOCK TABLE portfolio_accounts IN ACCESS EXCLUSIVE MODE`);
      const a = account();
      for (;;) {
        const w = await pool.query(
          "SELECT 1 FROM pg_locks WHERE relation = 'portfolio_accounts'::regclass AND NOT granted",
        );
        if (w.rowCount !== 0) break;
        await new Promise((ok) => setTimeout(ok, 20));
      }
      await fillState(orderId, "filled", undefined, tx);
      await post(orderId, tx);
      return { a };
    });
    assert.equal(heldOf(await reading.a), 300);
    assert.equal(heldOf(await account()), 300);
  });

  void it("a run that ended unsent counts for nobody, although its send was recorded in time", async () => {
    await seed();
    on();
    const p = await stored({ size: 380 });
    const answer = await runRouting(db, p.id, true, {
      log: (l) => ({
        ...l,
        append: async (e, after, ticket) => {
          await l.append(e, after, ticket);
          if (e.type === "attempt") freeze(p.expiresAt + 1);
        },
      }),
    });
    assert.ok(answer.status === "ran" && answer.run.filled === 0);
    const types = (await log(p.id)).map((e) => e.type);
    assert.deepEqual(types, ["baseline", "intent", "attempt", "not_sent", "abandoned"]);
    assert.equal(heldOf(await account()), 0);
    await status(db, clock.now - 1, "open");
    await book(db, clock.now - 1, [["0.49", "2000"]], [["0.50", "2000"]]);
    await heartbeat(db, clock.now - 1);
    assert.equal((await ran((await stored({ size: 380 })).id)).filled, 380);
  });

  void it("an order logged as sent counts whole until its fate is known; one in a settled contract does not", async () => {
    await seed();
    on();
    const p = await stored({ size: 300 });
    let dead = false;
    const gone = () => Promise.reject(new Error("the process is gone"));
    await runRouting(db, p.id, true, {
      log: (l) => ({
        ...l,
        append: async (e, after, ticket) => {
          if (dead) await gone();
          await l.append(e, after, ticket);
          if (e.type === "attempt") {
            dead = true;
            await gone();
          }
        },
        wrote: (after, ticket) => (dead ? gone() : l.wrote(after, ticket)),
        readAll: () => (dead ? gone() : l.readAll()),
      }),
    }).catch(() => null);
    assert.deepEqual([of(await log(p.id), "attempt"), of(await log(p.id), "fill")], [1, 0]);
    const a = await account();
    assert.equal(heldOf(a), 300);
    assert.ok(a.freeMicro <= 9_850_000_000n, String(a.freeMicro));
    assert.ok(a.exposure.capital.available <= 9850, String(a.exposure.capital.available));
    assert.match((await ran((await stored({ size: 300 })).id)).reason ?? "", /per position/);
    const paper = await placed({ size: 20 });
    assert.equal(heldOf(await account()), 320);
    await fillState(paper.orderId);
    assert.equal(heldOf(await account()), 320);
    await settle(db, clock.now, "1");
    const after = await account();
    assert.deepEqual([heldOf(after), after.freeMicro], [0, 10_000_000_000n]);
  });

  void it("a run that filled less than its paper order may still buy takes nothing off what the order counts for", async () => {
    await seed();
    on();
    const a = await placed({ size: 300 });
    const r = await runRouting(db, a.p.id, true, {
      venue: (v) => {
        v.inject({ op: "submit", kind: "partial_fill", maxQty: 10n });
      },
    });
    assert.ok(r.status === "ran" && r.run.filled === 10);
    assert.equal(heldOf(await account()), 300);
  });

  void it("a paper order whose outstanding part cannot be determined refuses the run and is named; its own working order does not count", async () => {
    await seed();
    on();
    const a = await placed({ size: 380 });
    // its own order still works: the run stands for that purchase
    assert.equal((await ran(a.p.id)).status, "filled");
    await fillState(a.orderId, "partially_filled", "10");
    const r = await runRouting(db, (await stored({ size: 1 })).id, true);
    assert.ok(r.status !== "ran", r.status);
    assert.match(r.reason, new RegExp(`paper order ${a.orderId} cannot be determined`));
  });

  void it("a run that filled more than its paper order did counts only for the difference", async () => {
    await seed();
    on();
    const a = await placed({ size: 300 });
    assert.equal((await ran(a.p.id)).filled, 300);
    await fillState(a.orderId, "expired", "100");
    const held = await account();
    assert.equal(heldOf(held), 300);
    assert.ok(held.freeMicro <= 9_850_000_000n && held.freeMicro > 9_840_000_000n);
  });

  void it("a send recorded after the preview's expiry counts for nobody, also when its run is asked for again", async () => {
    // In the past, unlike the others: the database records these sends after their previews have expired.
    clock.now = Date.parse("2026-11-29T15:00:00Z");
    try {
      await seed();
      on();
      const a = await stored({ size: 300 });
      const got: { b?: RoutingRun } = {};
      let dead = false;
      const gone = () => Promise.reject(new Error("the process is gone"));
      await runRouting(db, a.id, true, {
        log: (l) => ({
          ...l,
          append: async (e, after, ticket) => {
            if (dead) await gone();
            if (e.type === "attempt") {
              // held up here past its turn, while another run is decided
              freeze(clock.now + TURN.ttlMs + 1);
              await status(db, clock.now - 1, "open");
              await book(db, clock.now - 1, [["0.49", "2000"]], [["0.50", "2000"]]);
              await heartbeat(db, clock.now - 1);
              got.b = await ran((await stored({ size: 300 })).id);
              await l.append(e, after, ticket);
              dead = true;
              await gone();
            }
            await l.append(e, after, ticket);
          },
          wrote: (after, ticket) => (dead ? gone() : l.wrote(after, ticket)),
          readAll: () => (dead ? gone() : l.readAll()),
        }),
      }).catch(() => null);
      assert.equal(got.b?.filled, 300);
      assert.equal(of(await log(a.id), "attempt"), 1);
      assert.equal(heldOf(await account()), 300, "only the second run bought");
      const r = await ran(a.id);
      assert.deepEqual([r.status, r.filled], ["not_filled", 0]);
      assert.match(r.reason ?? "", /expired before the simulated order was sent/);
      assert.equal(heldOf(await account()), 300);
    } finally {
      clock.now = T + 1000 * HOUR;
    }
  });

  /** Set when the database recorded some attempts of a run, which it does by its own clock. */
  const recordedAt = (id: string, attempts: string, ms: number) =>
    force(
      "simulated_order_events",
      `UPDATE simulated_order_events SET recorded_at = to_timestamp(${String(ms / 1000)})
       WHERE run_id = 'routing:${id}' AND event->>'type' = 'attempt'
         AND seq IN (SELECT seq FROM simulated_order_events WHERE run_id = 'routing:${id}'
           AND event->>'type' = 'attempt' ORDER BY seq ${attempts})`,
    );

  void it("a second attempt recorded after the expiry counts for nobody, when the first in time was not sent", async () => {
    clock.now = Date.parse("2026-11-29T15:00:00Z");
    try {
      await seed();
      on();
      const a = await stored({ size: 380 });
      const start = clock.now;
      const got: { b?: RoutingRun } = {};
      let tries = 0;
      let dead = false;
      const gone = () => Promise.reject(new Error("the process is gone"));
      await runRouting(db, a.id, true, {
        log: (l) => ({
          ...l,
          append: async (e, after, ticket) => {
            if (dead) await gone();
            if (e.type === "attempt" && (tries += 1) === 1) {
              await l.append(e, after, ticket);
              await recordedAt(a.id, "LIMIT 1", start);
              // the write took longer than a send may follow it
              freeze(start + 1_100);
              return;
            }
            if (e.type === "attempt") {
              freeze(start + TURN.ttlMs + 1_200);
              await status(db, clock.now - 1, "open");
              await book(db, clock.now - 1, [["0.49", "2000"]], [["0.50", "2000"]]);
              await heartbeat(db, clock.now - 1);
              got.b = await ran((await stored({ size: 380 })).id);
              await l.append(e, after, ticket);
              dead = true;
              await gone();
            }
            await l.append(e, after, ticket);
          },
          wrote: (after, ticket) => (dead ? gone() : l.wrote(after, ticket)),
          readAll: () => (dead ? gone() : l.readAll()),
        }),
      }).catch(() => null);
      assert.deepEqual([tries, got.b?.filled], [2, 380]);
      assert.equal(heldOf(await account()), 380, "only the second run bought");
      const r = await ran(a.id);
      assert.deepEqual([r.status, r.filled], ["not_filled", 0]);
      assert.match(r.reason ?? "", /expired before the simulated order was sent/);
      assert.equal(heldOf(await account()), 380);
    } finally {
      clock.now = T + 1000 * HOUR;
    }
  });

  /** The database's own clock, unix ms. */
  const databaseNow = async (): Promise<number> => {
    const r = await pool.query<{ ms: string }>(
      "SELECT floor(date_part('epoch', clock_timestamp()) * 1000)::bigint AS ms",
    );
    return Number(r.rows[0]?.ms);
  };

  void it("an attempt recorded before the expiry and committed after it is not missed by a run decided in between", async () => {
    const c = await pool.connect();
    try {
      // By the real clock, which is the database's: the preview expires five seconds from now
      // (`seed` sets the clock an hour on).
      clock.now = (await databaseNow()) - 55_000 - HOUR;
      await seed();
      on();
      const at = clock.now;
      const a = await stored({ size: 380 });
      let dead = false;
      const gone = () => Promise.reject(new Error("the process is gone"));
      await runRouting(db, a.id, true, {
        log: (l) => ({
          ...l,
          append: async (e, after, ticket) => {
            if (dead) await gone();
            await l.append(e, after, ticket);
            dead = e.type === "intent";
            if (dead) await gone();
          },
          wrote: (after, ticket) => (dead ? gone() : l.wrote(after, ticket)),
          readAll: () => (dead ? gone() : l.readAll()),
        }),
      }).catch(() => null);
      const events = await log(a.id);
      assert.deepEqual(
        events.map((e) => e.type),
        ["baseline", "intent"],
      );
      const intent = events.at(1);
      assert.ok(intent?.type === "intent");
      const attempt = { type: "attempt", key: intent.key, attempt: 1, windowMs: 1_000, at };
      await c.query("BEGIN");
      const { rows } = await c.query<{ ms: number }>(
        `INSERT INTO simulated_order_events (run_id, writer, write_no, seq, event)
         VALUES ($1, gen_random_uuid(), 1, 3, $2) RETURNING date_part('epoch', recorded_at) * 1000 AS ms`,
        [`routing:${a.id}`, JSON.stringify(attempt)],
      );
      assert.ok(rows[0].ms < a.expiresAt, "recorded in time");
      while ((await databaseNow()) <= a.expiresAt + 200)
        await new Promise((ok) => setTimeout(ok, 50));
      freeze(await databaseNow());
      await status(db, clock.now - 1, "open");
      await book(db, clock.now - 1, [["0.49", "2000"]], [["0.50", "2000"]]);
      await heartbeat(db, clock.now - 1);
      const b = await ran((await stored({ size: 380 })).id);
      await c.query("COMMIT");
      assert.deepEqual([b.status, b.filled], ["not_routed", 0]);
      assert.match(b.reason ?? "", /maximum per position/);
      assert.equal((await ran(a.id)).filled, 380);
      assert.equal(heldOf(await account()), 380);
    } finally {
      await c.query("ROLLBACK");
      c.release();
      clock.now = T + 1000 * HOUR;
    }
  });

  void it("whatever became of its attempts, a run counts for what it can still fill, and just after its expiry never for less", async () => {
    clock.now = Date.parse("2026-11-29T15:00:00Z");
    try {
      await seed();
      on();
      const p = await stored({ size: 300 });
      await ran(p.id);
      const head = (await log(p.id)).filter((e) => e.type === "baseline" || e.type === "intent");
      const intent = head.at(1);
      assert.ok(head.length === 2 && intent?.type === "intent");
      const { key, at } = intent;
      freeze(p.expiresAt + 1);
      const ends = [[], ["not_sent"], ["timed_out"], ["timed_out", "absent"], ["absent"]] as const;
      type Try = { late: boolean; end: (typeof ends)[number] };
      const one = (late: boolean): Try[] => ends.map((end) => ({ late, end }));
      const all: Try[][] = [];
      // in time first, then late: the database's clock does not go back
      const grow = (seq: Try[]) => {
        if (seq.length > 0) all.push(seq);
        if (seq.length === 3) return;
        const next = seq.at(-1)?.late ? one(true) : [...one(false), ...one(true)];
        // three are enough to see if only the first and the last are looked at
        for (const t of next) if (seq.length < 2 || t.end.length === 0) grow([...seq, t]);
      };
      grow([]);
      assert.equal(all.length, 10 + 75 + 100);
      for (const [seq, justExpired] of all.flatMap((s) => [
        [s, false] as const,
        [s, true] as const,
      ])) {
        await wipeRuns();
        const validUntil = justExpired ? (await databaseNow()) - 1_000 : p.expiresAt;
        freeze(validUntil + 1);
        const events: ExecEvent[] = [
          ...head.map((e) =>
            e.type === "intent" ? { ...e, intent: { ...e.intent, validUntil } } : e,
          ),
          ...seq.flatMap((t, i): ExecEvent[] => [
            { type: "attempt", key, attempt: i + 1, windowMs: 1_000, at },
            ...t.end.map((type): ExecEvent => ({ type, key, at })),
          ]),
        ];
        const l = databaseLog(`routing:${p.id}`);
        for (const [i, e] of events.entries()) await l.append(e, i, {});
        const inTime = seq.filter((t) => !t.late).length;
        if (inTime > 0) await recordedAt(p.id, `LIMIT ${String(inTime)}`, validUntil - 1);
        const name = JSON.stringify({ seq, justExpired });
        const may = seq.some((t) => !t.late && t.end[0] !== "not_sent");
        // just expired, an attempt in time may still come to light: it holds its room
        assert.equal(heldOf(await account()), may || justExpired ? 300 : 0, `counted: ${name}`);
        const r = await ran(p.id);
        // A late attempt left in doubt, which the executor does not write: it is never called ended.
        const doubt = seq.some(
          (t, i) => t.end[0] === "timed_out" || (i < seq.length - 1 && t.end[0] !== "not_sent"),
        );
        const none = doubt ? "unfinished" : "not_filled";
        assert.deepEqual([r.status, r.filled], may ? ["filled", 300] : [none, 0], name);
        // "not filled" is said only of a run that is given up in the log, which counts for nothing at once
        const holds = may || (doubt && justExpired);
        assert.equal(heldOf(await account()), holds ? 300 : 0, `counted after: ${name}`);
        // the order was not sent after its expiry
        const sends = (await log(p.id)).filter((e) => e.type === "attempt").length;
        assert.equal(sends, seq.length, name);
      }
    } finally {
      clock.now = T + 1000 * HOUR;
    }
  });

  void it("runs that no longer matter are not counted against the most that can be read; the reason names what is wrong", async () => {
    await seed();
    on();
    const first = await stored();
    await ran(first.id);
    const intent = (await log(first.id)).find((e) => e.type === "intent");
    assert.ok(intent?.type === "intent");
    const old = (id: string, over: Partial<typeof intent.intent>) => {
      const key = `routing:${id}:sim-polymarket`;
      return databaseLog(`routing:${id}`).append(
        { ...intent, key, intent: { ...intent.intent, key, ...over } },
        0,
        {},
      );
    };
    // never sent and expired by the database's clock, or in a settled contract
    await settle(db, clock.now, "1");
    await force(
      "contract_settlements",
      "UPDATE contract_settlements SET contract_id = 'settled-one'",
    );
    for (let i = 0; i < 205; i++)
      await old(`pv-old-${String(i)}`, i % 2 ? { validUntil: 1 } : { contractId: "settled-one" });
    assert.equal((await ran((await stored()).id)).status, "filled");
    for (let i = 0; i < 199; i++) await old(`pv-open-${String(i)}`, { qty: 1n });
    await refused(
      (await stored()).id,
      /201 earlier simulated runs are in games that have not settled, and at most 200/,
    );
    await wipeRuns();
    // one row that cannot be read stops new runs, by name
    const bad = `{"type":"blocked","at":1,"key":"k","reason":{"$s":"\\"\\\\q\\""}}`;
    await old("pv-bad", {});
    await pool.query(
      `INSERT INTO simulated_order_events (run_id, seq, writer, write_no, event)
         VALUES ('routing:pv-bad', 2, gen_random_uuid(), 1, $1)`,
      [bad],
    );
    await refused(
      (await stored()).id,
      /event 2 of the simulated run routing:pv-bad cannot be read/,
    );
    await wipeRuns();
    const q = await stored();
    await ran(q.id);
    await force(
      "simulated_order_events",
      `DELETE FROM simulated_order_events WHERE run_id = 'routing:${q.id}' AND event->>'type' = 'baseline'`,
    );
    await refused(
      (await stored()).id,
      new RegExp(`event 1 of the simulated run routing:${q.id} is missing`),
    );
  });

  void it("refuses a contract, a book or a level that changed or cannot be read since the preview", async () => {
    const cases: [string, RegExp, () => Promise<unknown>][] = [
      [
        "new rules",
        /rules changed since the preview/,
        () => {
          const cols =
            "venue, contract_id, valid_from, raw_hash, spec, complete, missing, review_status";
          return pool.query(
            `INSERT INTO contract_spec_versions (version, ${cols})
               SELECT 2, venue, contract_id, valid_from + interval '23 hours', 'h2', spec, complete, missing, review_status
               FROM contract_spec_versions`,
          );
        },
      ],
      [
        "quarantined book",
        /the book recorded with the preview is not usable/,
        () =>
          force("venue_book_snapshots", "UPDATE venue_book_snapshots SET quarantined_at = now()"),
      ],
      [
        "unreadable level",
        /a level of the recorded book could not be read/,
        () =>
          force(
            "venue_book_snapshots",
            `UPDATE venue_book_snapshots SET asks = '[["0.50","2000"],["x","1"]]'`,
          ),
      ],
    ];
    on();
    for (const [, why, change] of cases) {
      await seed();
      const p = await stored();
      await change();
      await refused(p.id, why);
    }
    // an old book: the preview was made from it, and it is too old to route on
    await seed();
    freeze(clock.now + MAX_STALE_MS + 1);
    await refused((await stored()).id, /the book recorded with the preview is too old/);
  });

  void it("a decision made while a call waited for its turn is not made again; a turn outlasts a preview by a minute", async () => {
    await seed();
    on();
    const p = await stored({ limitPrice: 0.4 });
    let first = true;
    const r = await runRouting(db, p.id, true, {
      log: (l) => ({
        ...l,
        readAll: async () => {
          const was = await l.readAll();
          if (first) {
            first = false;
            await ran(p.id);
          }
          return was;
        },
      }),
    });
    assert.ok(r.status === "ran" && r.run.status === "not_routed");
    assert.equal((await log(p.id)).length, 1);
    assert.ok(TURN.ttlMs >= p.expiresAt - p.createdAt + 60_000);
  });

  void it("a call whose time is up writes nothing more and gives its turn back", async () => {
    await seed();
    on();
    const p = await stored();
    const slow = await runRouting(db, p.id, true, {
      limitMs: 600,
      log: (l) => ({
        ...l,
        append: async (e, after, ticket) => {
          await new Promise((ok) => setTimeout(ok, 500));
          await l.append(e, after, ticket);
        },
      }),
    });
    assert.equal(slow.status, "busy");
    const left = await log(p.id);
    assert.ok(left.length < 4, String(left.length));
    // no time has passed: the turn was given back, it did not end
    assert.equal((await ran((await stored()).id)).status, "filled");
    await new Promise((ok) => setTimeout(ok, 1_500));
    assert.deepEqual(await log(p.id), left);
    assert.equal((await ran(p.id)).filled, 10);
  });

  void it("a call that gives up while it waits for an answer gives its turn back with its own", async () => {
    await seed();
    on();
    const p = await stored();
    let reads = 0;
    const hung = await runRouting(db, p.id, true, {
      limitMs: 50,
      // the second read is the one in the turn; it is never answered
      log: (l) => ({
        ...l,
        readAll: () => ((reads += 1) === 2 ? new Promise(() => undefined) : l.readAll()),
      }),
    });
    assert.deepEqual([hung.status, reads], ["busy", 2]);
    assert.equal((await ran((await stored()).id)).status, "filled");
    assert.equal((await ran(p.id)).status, "filled");
  });

  void it("a call that gives up while a write is unanswered keeps its turn: the write may yet land", async () => {
    await seed();
    on();
    const p = await stored();
    let writes = 0;
    const hung = await runRouting(db, p.id, true, {
      limitMs: 5_000,
      log: (l) => ({
        ...l,
        append: () => {
          writes += 1;
          return new Promise(() => undefined);
        },
      }),
    });
    assert.deepEqual([hung.status, writes], ["busy", 1]);
    const held = () => pool.query("SELECT 1 FROM job_leases WHERE name = $1", [TURN.name]);
    await new Promise((ok) => setTimeout(ok, 500));
    assert.equal((await held()).rowCount, 1);
    const next = await runRouting(db, (await stored()).id, true);
    assert.ok(next.status === "busy", next.status);
    assert.match(next.reason, /another simulated run is being decided/);
  });

  const oldAccount = async (contractId: string, contracts: number, price: number) => {
    await createPaperAccount(db, vault, {
      id: "paper-old",
      mode: "live_paper",
      strategy: "A",
      capital: micro("1000"),
      venue: "polymarket",
      at: clock.now - 72 * HOUR,
    });
    await appendEvents(db, vault, [
      buy(contractId, contracts, price, {
        accountId: "paper-old",
        venueTime: clock.now - 3000,
        venueRecordId: "b3-old",
      }),
    ]);
  };

  void it("the daily loss limit stops a run", async () => {
    await seed();
    on();
    await oldAccount(CID, 800, 0.9);
    await refused((await stored()).id, /^the risk policy stops new trades: /);
  });

  void it("an unknown risk state stops a run", async () => {
    await seed();
    on();
    await oldAccount("777", 1, 0.5);
    await refused((await stored()).id, /^the paper account's risk state is unknown: /);
  });
});
