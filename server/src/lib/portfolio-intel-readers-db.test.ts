/**
 * A5 — the portfolio readers against a real Postgres: runs only when
 * VENUE_TEST_DATABASE_URL is set, under the lock the other database tests
 * share. The clock is frozen, because the entry points take as_of from it
 * and from nowhere else. It stands outside `portfolio-intel/` because no
 * file in there may read the environment (`review-fixes.test.ts`).
 */

import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../db/client.ts";
import * as schema from "../db/schema/index.ts";
import { consensusProbabilities } from "../db/schema/odds-snapshots.ts";
import { outcomeProbs } from "./contract-spec/payout.ts";
import { costEstimatorAt, estimateCostsAt } from "./costs/estimate-read.ts";
import { eligibleProbability } from "./ev/signal.ts";
import { buy, fee } from "./ledger/ledger-fake.ts";
import { appendEvents } from "./ledger/store.ts";
import { vaultFrom } from "./ledger/vault.ts";
import { writeServingForecasts } from "./lifecycle/serving-store.ts";
import { INITIAL_SERVING } from "./lifecycle/slot-read.ts";
import { createPaperAccount } from "./paper-trading/accounts.ts";
import { book, CID, heartbeat, seedContract, status, WIPE } from "./paper-trading/paper-db-fake.ts";
import { micro } from "./pnl/dec.ts";
import { analyzeChange } from "./portfolio-intel/change-analysis.ts";
import {
  storedEventsAt,
  storedForecastAt,
  storedSignalLoader,
} from "./portfolio-intel/forecast-read.ts";
import { NO_SIGNAL_REASON, optimizeAllocation } from "./portfolio-intel/optimizer.ts";
import { storedCandidateAt, storedPortfolioAt } from "./portfolio-intel/portfolio-read.ts";
import { riskStateAt } from "./portfolio-intel/risk-state-read.ts";
import { probabilitySensitivity } from "./portfolio-intel/sensitivity.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
const HOUR = 3_600_000;
const T = Date.parse("2026-11-29T15:00:00Z");
const KICKOFF = T + 48 * HOUR;
const GAME = "2026_12_MIA_BUF";
const SERVED = "2099_01_MIA_BUF";
const REF = { contractId: CID, side: "yes" as const };

void describe(
  "the portfolio readers on stored data (A5)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const clean = async () => {
      await db.execute(WIPE);
      await db
        .delete(consensusProbabilities)
        .where(eq(consensusProbabilities.canonicalGameId, GAME));
      await db.delete(schema.canonicalGames).where(eq(schema.canonicalGames.gameId, GAME));
      await db.delete(schema.canonicalGames).where(eq(schema.canonicalGames.gameId, SERVED));
    };
    const game = (gameId: string, kickoffMs: number, espnEventId: string) =>
      db.insert(schema.canonicalGames).values({
        gameId,
        season: 2026,
        week: 12,
        seasonType: "REG",
        homeTeamKey: "nfl:BUF",
        awayTeamKey: "nfl:MIA",
        kickoffAt: new Date(kickoffMs),
        neutralSite: false,
        espnEventId,
      });
    const consensus = (at: number, home: string, kickoffMs = KICKOFF) =>
      db.insert(consensusProbabilities).values({
        canonicalGameId: GAME,
        asOf: new Date(at),
        kickoffAt: new Date(kickoffMs),
        provider: "the-odds-api",
        aggregateMethod: "median",
        noVigMethod: "proportional",
        homeProb: home,
        awayProb: String(1 - Number(home)),
        bookCount: 9,
        books: [],
      });
    /** A fresh feed at a time: the contract open, its book and a heartbeat. */
    const fresh = async (at: number, bid = "0.49", ask = "0.50") => {
      await status(db, at, "open");
      await book(db, at, [[bid, "2000"]], [[ask, "2000"]]);
      await heartbeat(db, at);
    };
    const freeze = (at: number) => {
      mock.timers.reset();
      mock.timers.enable({ apis: ["Date"], now: at });
    };
    const ask = () => optimizeAllocation(db, { accountType: "paper", candidates: [REF] });
    const noChange = { accountType: "paper" as const, change: { add: [], reduce: [] } };

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await clean();
      await seedContract(db, T - 24 * HOUR);
      await game(GAME, KICKOFF, "a5-game");
      await fresh(T - 1000);
      freeze(T);
    });
    after(async () => {
      mock.timers.reset();
      await clean();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("R5: with no account the risk state is unknown, not none active, and every entry point refuses", async () => {
      assert.deepEqual(await riskStateAt(db, "paper", T), {
        state: "unknown",
        asOf: T,
        reason: "no paper account exists",
      });
      const a = await ask();
      assert.equal(a.status, "refused");
      assert.match(a.reasons[0], /risk state is unknown: no paper account exists/);
      const s = await probabilitySensitivity(db, { accountType: "paper", candidates: [REF] });
      assert.equal(s.base.status, "refused");
      const c = await analyzeChange(db, noChange);
      assert.ok(!c.ok && /unknown: no paper account exists/.test(c.reason));
    });

    void it("R2: an event is the stored schedule and the consensus as of then; missing, old, moved or started gives no probabilities", async () => {
      const at = async (asOf: number) => (await storedEventsAt(db, [GAME, GAME], asOf))[0];
      assert.match((await at(T)).unavailable ?? "", /no market consensus is stored/);
      await consensus(T - HOUR, "0.6");
      await consensus(T + HOUR, "0.9");
      const e = await at(T);
      const o = outcomeProbs(0.6, "REG");
      assert.deepEqual(e, {
        eventId: GAME,
        league: "nfl",
        home: "nfl:BUF",
        away: "nfl:MIA",
        week: "2026 week 12",
        outcomes: ["home", "tie", "away"],
        kickoffMs: KICKOFF,
        probabilities: [o.homeWin, o.tie, o.awayWin],
      });
      assert.equal((await at(T + HOUR)).probabilities?.[0], outcomeProbs(0.9, "REG").homeWin);
      const old = await at(T + 38 * HOUR);
      assert.deepEqual([old.probabilities, old.kickoffMs], [null, KICKOFF]);
      assert.match(old.unavailable ?? "", /more than 36 hours old/);
      assert.match((await at(KICKOFF)).unavailable ?? "", /has started/);
      const move = (k: number) =>
        db
          .update(schema.canonicalGames)
          .set({ kickoffAt: new Date(k) })
          .where(eq(schema.canonicalGames.gameId, GAME));
      await move(KICKOFF + 3 * HOUR);
      assert.match((await at(T)).unavailable ?? "", /different kickoff time/);
      await move(KICKOFF);
      assert.deepEqual(await storedEventsAt(db, ["2026_99_XX_YY"], T), []);
    });

    void it("R2: a forecast is the production model's stored one, under the serving rules, and never an experimental model's", async () => {
      // the database stamps the write, so this part runs on the real clock
      mock.timers.reset();
      const now = Date.now();
      const kickoff = now + 72 * HOUR;
      await game(SERVED, kickoff, "a5-served");
      const { model, version } = INITIAL_SERVING;
      const row = (m: string) => ({
        model: m,
        modelVersion: version,
        gameId: SERVED,
        providerEventId: "a5-served",
        season: 2026,
        decision: "report" as const,
        pHomeWin: 0.64,
        kickoffMs: kickoff,
        inputs: {},
      });
      const rollback = new Error("rolled back");
      await assert.rejects(
        db.transaction(async (t) => {
          const tx = t as unknown as DB;
          const read = (signal: string, asOf: number) => storedForecastAt(tx, signal, SERVED, asOf);
          const later = now + 60_000;
          const why = async (signal: string, asOf: number) => {
            const f = await read(signal, asOf);
            return f.ok ? "ok" : f.reason;
          };
          assert.match(await why(model, later), /no forecast for this game yet/);
          const w = await writeServingForecasts(tx, [row(model), row("v_adjustments")]);
          assert.deepEqual(w, { written: 2, refused: 0 });
          const f = await read(model, later);
          assert.ok(f.ok);
          assert.deepEqual([f.signal, f.version, f.pHome], [model, version, 0.64]);
          assert.match(await why("v_adjustments", later), /not the model in production/);
          assert.match(await why("market consensus", later), /not the model in production/);
          assert.match(await why(model, now + 40 * HOUR), /more than 36 hours old/);
          assert.match(await why(model, now - HOUR), /from after as_of/);
          assert.match(await why(model, kickoff), /only before kickoff/);
          // its spread is not stored: the loader says so and the eligibility gate refuses it, even for an approved signal
          const load = storedSignalLoader(tx);
          const p = await load(model, SERVED, later);
          assert.ok(p?.source === "signal");
          assert.deepEqual([p.pHome, p.samples, p.evidence], [0.64, [], false]);
          const approved = [
            { signal: model, version, decision: "early" as const, segments: ["all" as const] },
          ];
          assert.equal(
            await eligibleProbability(approved as never, SERVED, kickoff, later, load),
            null,
          );
          throw rollback;
        }),
        rollback,
      );
      freeze(T);
    });

    void it("R5: an account with no response on is none active; the optimizer runs on stored inputs and returns no action", async () => {
      await createPaperAccount(db, vault, {
        id: "paper-a5",
        mode: "live_paper",
        strategy: "A",
        capital: micro("200"),
        venue: "polymarket",
        at: T - 500,
      });
      assert.deepEqual(await riskStateAt(db, "paper", T), {
        state: "none active",
        asOf: T,
        drawdownPct: 0,
      });
      const a = await ask();
      assert.deepEqual([a.status, a.reasons], ["no_action", [NO_SIGNAL_REASON]]);
      assert.deepEqual([a.asOf, a.totals.stakeUsd, a.allocations], [T, 0, []]);
      const s = await probabilitySensitivity(db, { accountType: "paper", candidates: [REF] });
      assert.deepEqual([s.base.status, s.noise.maxStakeUsd], ["no_action", 0]);
      // paper only: there is no live account, and the paper one does not stand in for it
      const live = await optimizeAllocation(db, { accountType: "live", candidates: [REF] });
      assert.equal(live.status, "refused");
      assert.match(live.reasons[0], /no live account exists/);
      // a contract with no stored record is left out with the reason
      const none = await optimizeAllocation(db, {
        accountType: "paper",
        candidates: [{ contractId: "nope", side: "yes" }],
      });
      assert.equal(none.status, "no_action");
      assert.deepEqual(none.leftOut, [
        {
          candidateId: "nope:yes",
          reason: "unavailable: unknown contract, or not mapped to a game",
        },
      ]);
    });

    void it("R2: a candidate's costs are estimateCostsAt's at every size; a stale book has none", async () => {
      const x = await storedCandidateAt(db, REF, T);
      assert.ok(x.ok, x.ok ? "" : x.reason);
      const many = await costEstimatorAt(db, CID, "yes", T);
      for (const n of [5, 100, 1999, 5000]) {
        const one = await estimateCostsAt(db, CID, "yes", n, T);
        assert.deepEqual(x.value.costs(n), one, String(n));
        assert.deepEqual(many(n), one, String(n));
      }
      assert.equal(x.value.eventId, GAME);
      assert.equal(x.value.rule?.spec.identity.canonicalGameId, GAME);
      assert.equal(x.value.minContracts, 5);
      const stale = await storedCandidateAt(db, REF, T + 6 * HOUR);
      assert.ok(stale.ok, stale.ok ? "" : stale.reason);
      const k = stale.value.costs(100);
      assert.ok(!k.available && /stale order book/.test(k.reason));
    });

    void it("holdings and an addition's cost come from the ledger and the costs module", async () => {
      // written to the ledger directly: the paper engine would hold this account to the policy's limits
      const at = { accountId: "paper-a5", venueTime: T + 2000 };
      await appendEvents(db, vault, [
        buy(CID, 200, 0.5, { ...at, venueRecordId: "a5-fill" }),
        fee(CID, "buy", -2.5, { ...at, venueRecordId: "a5-fee" }),
      ]);
      freeze(T + 5000);
      const held = await storedPortfolioAt(db, "paper", T + 5000);
      assert.ok(held.ok);
      const h = held.value.positions;
      assert.deepEqual(
        h.map((x) => [x.id, x.accountType, x.eventId, x.contracts, x.payoutBy?.["tie"]]),
        [[`paper-a5:${CID}`, "paper", GAME, 200, 0.5]],
      );
      assert.equal(h[0].outcome, h[0].teamKey === "nfl:BUF" ? "home" : "away");
      assert.ok(h[0].costUsd === 102.5 && held.value.capitalUsd < 200);

      const c = await analyzeChange(db, {
        accountType: "paper",
        change: {
          add: [{ ...REF, contracts: 50 }],
          reduce: [{ positionId: `paper-a5:${CID}`, contracts: 100 }],
        },
      });
      assert.ok(c.ok, c.ok ? "" : c.reason);
      assert.deepEqual(c.riskState, { state: "none active", responses: [] });
      const k = await estimateCostsAt(db, CID, "yes", 50, T + 5000);
      assert.ok(k.available);
      const cash = 50 * k.averagePrice + k.subtractUsd;
      const added = c.proposed.tail.worstCaseLossUsd - c.current.tail.worstCaseLossUsd / 2;
      assert.ok(added >= cash - 0.011 && added <= cash + 0.021, `${String(added)} ${String(cash)}`);
      const a = await ask();
      assert.deepEqual([a.status, a.reasons], ["no_action", [NO_SIGNAL_REASON]]);
      // a size the stored book cannot fill is a refusal, not a number
      const big = await analyzeChange(db, {
        accountType: "paper",
        change: { add: [{ ...REF, contracts: 5000 }], reduce: [] },
      });
      assert.ok(!big.ok && /cannot fill that size/.test(big.reason));
    });

    void it("R5: a drawdown past the policy's level is active, with its responses, and they reach the analysis", async () => {
      await fresh(T + 60_000, "0.20", "0.22");
      freeze(T + 61_000);
      const r = await riskStateAt(db, "paper", T + 61_000);
      assert.equal(r.state, "active", JSON.stringify(r));
      assert.ok(r.responses.length > 0 && r.drawdownPct > 0.2);
      const c = await analyzeChange(db, noChange);
      assert.ok(c.ok, c.ok ? "" : c.reason);
      assert.deepEqual(c.riskState, { state: "active", responses: r.responses });
      assert.equal((await ask()).status, "no_action");
    });

    void it("R5: a stale mark or a failed read is unknown, and nothing is analysed", async () => {
      freeze(T + 3 * HOUR);
      const r = await riskStateAt(db, "paper", T + 3 * HOUR);
      assert.equal(r.state, "unknown");
      assert.match(r.reason, /a mark is stale or missing/);
      assert.equal((await ask()).status, "refused");
      const c = await analyzeChange(db, noChange);
      assert.ok(!c.ok && /unknown: .*stale/.test(c.reason));
      freeze(T + 61_000);
      const undo = new Error("rolled back");
      await assert.rejects(
        db.transaction(async (t) => {
          await t.execute(sql`ALTER TABLE ledger_events RENAME TO ledger_events_gone`);
          // a missing table is an unknown state here, not "no responses"
          const x = await riskStateAt(t as unknown as DB, "paper", T + 61_000);
          assert.equal(x.state, "unknown");
          assert.match(x.reason, /does not exist/);
          throw undo;
        }),
        undo,
      );
      assert.equal((await riskStateAt(db, "paper", T + 61_000)).state, "active");
    });
  },
);
