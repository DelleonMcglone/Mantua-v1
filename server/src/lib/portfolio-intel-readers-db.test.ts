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
import { modelServingForecasts } from "../db/schema/model-serving.ts";
import { consensusProbabilities } from "../db/schema/odds-snapshots.ts";
import { venueTopOfBook } from "../db/schema/venue-data-books.ts";
import type { ContractSpec } from "./contract-spec/model.ts";
import { outcomeProbs } from "./contract-spec/payout.ts";
import { costEstimatorAt, estimateCostsAt } from "./costs/estimate-read.ts";
import { eligibleProbability } from "./ev/signal.ts";
import { buy, ev, fee, sell } from "./ledger/ledger-fake.ts";
import { appendEvents, createAccount } from "./ledger/store.ts";
import { vaultFrom } from "./ledger/vault.ts";
import { writeServingForecasts } from "./lifecycle/serving-store.ts";
import { INITIAL_SERVING } from "./lifecycle/slot-read.ts";
import { createPaperAccount } from "./paper-trading/accounts.ts";
import { book, CID, heartbeat, seedContract, status, WIPE } from "./paper-trading/paper-db-fake.ts";
import { micro } from "./pnl/dec.ts";
import { getPnl } from "./pnl/get-pnl.ts";
import { analyzeChange } from "./portfolio-intel/change-analysis.ts";
import {
  storedEventsAt,
  storedForecastAt,
  storedSignalLoader,
} from "./portfolio-intel/forecast-read.ts";
import { NO_SIGNAL_REASON, optimizeAllocation } from "./portfolio-intel/optimizer.ts";
import { NO_RULE, storedCandidateAt, storedPortfolioAt } from "./portfolio-intel/portfolio-read.ts";
import { riskStateAt } from "./portfolio-intel/risk-state-read.ts";
import { probabilitySensitivity } from "./portfolio-intel/sensitivity.ts";
import { forgetTopSeries } from "./uncertainty/read.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
const HOUR = 3_600_000;
const T = Date.parse("2026-11-29T15:00:00Z");
const KICKOFF = T + 48 * HOUR;
const GAME = "2026_12_MIA_BUF";
const SERVED = "2099_01_MIA_BUF";
const REF = { contractId: CID, side: "yes" as const };

/** Payout rules no analysis can use, each as a change to the seeded spec. */
const UNUSABLE: [string, (s: ContractSpec) => void][] = [
  [
    "overtime excluded",
    (s) => {
      s.event.overtimeIncluded = { ...s.event.overtimeIncluded, value: false } as never;
    },
  ],
  [
    "a tie voids",
    (s) => {
      s.edge.tie = { ...s.edge.tie, value: { kind: "void", refund: "cost" } } as never;
    },
  ],
  [
    "a team that is not in the game",
    (s) => {
      s.identity.outcome = { kind: "winner", teamKey: "nfl:KC" };
    },
  ],
  [
    "a rule for another game",
    (s) => {
      s.identity.canonicalGameId = "2026_12_XX_YY";
    },
  ],
];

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
    /** Runs on a transaction that is always rolled back, so a case leaves nothing for the next one. */
    const undone = async (f: (tx: DB) => Promise<void>) => {
      const undo = new Error("rolled back");
      await assert.rejects(
        db.transaction(async (t) => {
          await f(t as unknown as DB);
          throw undo;
        }),
        undo,
      );
    };
    /** Changes the stored spec of the seeded contract, as a later version in force at T. */
    const respec = async (tx: DB, change: (s: ContractSpec) => void) => {
      const { contractSpecVersions: v } = schema;
      const { id: _id, ...row } = (await tx.select().from(v).where(eq(v.contractId, CID)))[0];
      const spec = structuredClone(row.spec) as ContractSpec;
      change(spec);
      await tx.insert(v).values({ ...row, spec, version: 2, validFrom: new Date(T - 2000) });
    };
    const setGame = (tx: DB, g: Partial<typeof schema.canonicalGames.$inferInsert>) =>
      tx.update(schema.canonicalGames).set(g).where(eq(schema.canonicalGames.gameId, GAME));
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
          // the feed's event id matches, the game does not
          await writeServingForecasts(tx, [{ ...row(model), gameId: "2099_01_XX_YY" }]);
          assert.match(await why(model, later), /forecast is for another game/);
          await tx.delete(modelServingForecasts);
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
          await tx
            .update(schema.canonicalGames)
            .set({ awayScore: 3 })
            .where(eq(schema.canonicalGames.gameId, SERVED));
          assert.match(await why(model, later), /only before kickoff/, "a final score");
          await tx
            .update(schema.canonicalGames)
            .set({ awayScore: null })
            .where(eq(schema.canonicalGames.gameId, SERVED));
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

    void it("costs: fixed numbers for a taker, a maker and the NO side of a stored book", async () => {
      await undone(async (tx) => {
        const at = T + 4 * HOUR;
        const levels: [string, string][] = [
          ["0.50", "100"],
          ["0.52", "100"],
        ];
        // two windows of an hour: the ask falls to the resting bid in the first and not in the second
        for (const [t, bid, offer] of [
          [at - 2 * HOUR, "0.49", "0.50"],
          [at - 1.5 * HOUR, "0.48", "0.49"],
          [at - HOUR, "0.49", "0.50"],
          [at, "0.49", "0.50"],
        ] as const)
          await tx.insert(venueTopOfBook).values({
            venue: "polymarket",
            contractId: CID,
            venueTs: new Date(t),
            receivedAt: new Date(t),
            bestBid: bid,
            bestAsk: offer,
            termsEffectiveDate: "2026-11-01",
          });
        await book(tx, at, [["0.49", "200"]], levels);
        // the other outcome token of the market, with its own book
        const { venueContracts: vc, contractSpecVersions: cv, venueBookSnapshots: vb } = schema;
        const c = (await tx.select().from(vc).where(eq(vc.contractId, CID)))[0];
        const { id: _s, ...v } = (await tx.select().from(cv).where(eq(cv.contractId, CID)))[0];
        const { id: _b, ...b } = (
          await tx
            .select()
            .from(vb)
            .where(eq(vb.receivedAt, new Date(at)))
        )[0];
        const spec = structuredClone(v.spec) as ContractSpec;
        spec.identity.outcome = { kind: "winner", teamKey: "nfl:BUF" };
        await tx.insert(vc).values({ ...c, contractId: "a5-no", outcomeLabel: "Bills" });
        await tx.insert(cv).values({ ...v, contractId: "a5-no", spec });
        await tx.insert(vb).values({
          ...b,
          contractId: "a5-no",
          bids: [["0.57", "300"]],
          asks: [["0.60", "300"]],
        });
        await tx.insert(schema.venueContractStatus).values({
          venue: "polymarket",
          contractId: "a5-no",
          status: "open",
          observedAt: new Date(at),
          termsEffectiveDate: "2026-11-01",
        });
        await heartbeat(tx, at);
        const priced = async (side: "yes" | "no", type: "taker" | "maker", n: number) => {
          const k = await estimateCostsAt(tx, CID, side, n, at, type);
          assert.ok(k.available, k.available ? "" : k.reason);
          return k;
        };
        // 100 at 0.50 and 50 at 0.52; the fee is 0.05 × p × (1 − p) a contract on each fill
        const taker = await priced("yes", "taker", 150);
        assert.deepEqual([taker.filledContracts, taker.unfilledContracts], [150, 0]);
        assert.ok(Math.abs(taker.averagePrice - 76 / 150) < 1e-5);
        assert.equal(taker.subtractUsd, 1.25 + 0.624);
        const maker = await priced("yes", "maker", 150);
        assert.deepEqual(
          [maker.filledContracts, maker.averagePrice, maker.maker?.fillProbability],
          [150, 0.49, 0.5],
        );
        // the NO is the other token, at the other token's price: 0.05 × 0.24 a contract
        const no = await priced("no", "taker", 150);
        assert.deepEqual(
          [no.contractId, no.filledContracts, no.averagePrice, no.subtractUsd],
          ["a5-no", 150, 0.6, 1.8],
        );
        const x = await storedCandidateAt(tx, { contractId: CID, side: "no" }, at);
        assert.ok(x.ok, x.ok ? "" : x.reason);
        assert.deepEqual(
          [x.value.contractId, x.value.side, x.value.outcome, x.value.teamKey],
          ["a5-no", "yes", "home", "nfl:BUF"],
        );
        const k = x.value.costs(150);
        assert.ok(k.available && k.averagePrice === 0.6);
        // the YES of that token is the same contract: named both ways, it is refused
        freeze(at);
        await tx.insert(schema.venueContractMappings).values(
          (await tx.select().from(schema.venueContractMappings)).map((m) => ({
            ...m,
            contractId: "a5-no",
          })),
        );
        const both = await optimizeAllocation(tx, {
          accountType: "paper",
          candidates: [
            { contractId: CID, side: "no" },
            { contractId: "a5-no", side: "yes" },
          ],
        });
        assert.equal(both.status, "refused");
        assert.match(both.reasons[0], /two candidates are the same contract/);
      });
      forgetTopSeries();
      freeze(T);
    });

    void it("a game with a final score has no probabilities and no candidate, whatever its kickoff says; a preseason game has none either", async () => {
      const event = async (tx: DB) => (await storedEventsAt(tx, [GAME], T))[0];
      assert.ok((await event(db)).probabilities, "priced before the change");
      for (const score of [
        { homeScore: 20, awayScore: 17 },
        { homeScore: 0, awayScore: null },
        { homeScore: null, awayScore: 0 },
      ])
        await undone(async (tx) => {
          await setGame(tx, score);
          const e = await event(tx);
          assert.equal(e.probabilities, null);
          assert.match(e.unavailable ?? "", /final score/);
          const a = await optimizeAllocation(tx, { accountType: "paper", candidates: [REF] });
          assert.equal(a.status, "no_action");
          assert.match(a.leftOut[0].reason, /unavailable: its game has a final score/);
        });
      await undone(async (tx) => {
        await setGame(tx, { seasonType: "PRE" });
        const e = await event(tx);
        assert.equal(e.probabilities, null);
        assert.match(e.unavailable ?? "", /not a regular season or playoff game/);
      });
    });

    void it("a closed market, and a payout rule that cannot be used, give no candidate", async () => {
      const why = async (tx: DB) => {
        const x = await storedCandidateAt(tx, REF, T);
        return x.ok ? "ok" : x.reason;
      };
      assert.equal(await why(db), "ok");
      await undone(async (tx) => {
        await status(tx, T - 500, "closed");
        assert.match(await why(tx), /the market is closed/);
      });
      for (const [name, change] of UNUSABLE)
        await undone(async (tx) => {
          await respec(tx, change);
          assert.match(await why(tx), /payout rule is not usable/, name);
        });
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
      // opened today with 100 dollars, the account has paid 2.50 in fees and holds at a loss
      assert.deepEqual(c.riskState, {
        state: "active",
        responses: [{ response: "stop_actionable", because: "the daily loss limit is breached" }],
      });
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

    void it("a holding whose payout rule cannot be used is carried at a total loss, on neither side", async () => {
      const at = T + 5000;
      for (const [name, change] of UNUSABLE)
        await undone(async (tx) => {
          await respec(tx, change);
          const h = await storedPortfolioAt(tx, "paper", at);
          assert.ok(h.ok);
          const [p] = h.value.positions;
          assert.deepEqual([p.outcome, p.payoutBy], [NO_RULE, undefined], name);
          const c = await analyzeChange(tx, noChange);
          assert.ok(c.ok, c.ok ? "" : c.reason);
          assert.equal(c.current.tail.badWeekLossUsd, 102.5, name);
          // lost in every outcome, not only in the ones against it
          assert.equal(c.current.risk.expectedPnlAtMarketUsd, -102.5, name);
        });
    });

    void it("a ledger that sold more than it held is refused", async () => {
      await undone(async (tx) => {
        await appendEvents(tx, vault, [
          sell(CID, 300, 0.5, {
            accountId: "paper-a5",
            venueTime: T + 3000,
            venueRecordId: "a5-oversold",
          }),
        ]);
        const h = await storedPortfolioAt(tx, "paper", T + 5000);
        assert.ok(!h.ok && /paper-a5:.* is inconsistent/.test(h.reason));
      });
    });

    void it("R5: a past day on a stale mark keeps the state unknown, with a fresh mark now and after the account is flat", async () => {
      const at = T + 24 * HOUR;
      freeze(at);
      await undone(async (tx) => {
        await status(tx, at - 1000, "open");
        await book(tx, at - 1000, [["0.49", "2000"]], [["0.50", "2000"]]);
        await heartbeat(tx, at - 1000);
        const now = await getPnl(tx, "paper", "season", null, at, "exit", at);
        assert.deepEqual(now.notFinalBecause, [], "nothing is stale now");
        const r = await riskStateAt(tx, "paper", at);
        assert.ok(r.state === "unknown", r.state);
        assert.match(r.reason, /1 day\(s\) of the equity curve rest on a stale mark/);
        const sold = { accountId: "paper-a5", venueTime: at - 500, venueRecordId: "a5-sold" };
        await appendEvents(tx, vault, [sell(CID, 200, 0.49, sold)]);
        const flat = await riskStateAt(tx, "paper", at);
        assert.ok(flat.state === "unknown", flat.state);
        assert.match(flat.reason, /1 day\(s\)/);
      });
      freeze(T + 5000);
    });

    void it("R5: a live account is confirmed only by a recent matched reconciliation that saw every ledger event", async () => {
      const DAY = 24 * HOUR;
      const id = "live-a5";
      const deposit = (venueTime: number, venueRecordId: string) =>
        ev({
          type: "deposit",
          amount: 100,
          accountId: id,
          venueTime,
          venueRecordId,
          source: "venue",
        });
      /** The state with these events and one or more runs, each `[when, status, when recorded]`. */
      const state = async (
        events: number[],
        runs: (readonly [at: number, status: string, recordedAt?: number])[],
      ) => {
        let out = "";
        await undone(async (tx) => {
          await createAccount(tx, vault, {
            id,
            type: "live",
            venue: "polymarket",
            currency: "USD",
            label: "Live",
          });
          await appendEvents(
            tx,
            vault,
            events.map((t) => deposit(t, `a5-${String(t)}`)),
          );
          const { recordedAt } = (
            await tx.select().from(schema.ledgerEvents).where(eq(schema.ledgerEvents.accountId, id))
          )[0];
          for (const [when, status, recorded] of runs)
            await tx.insert(schema.reconciliationRuns).values({
              accountId: id,
              at: new Date(when),
              status,
              derived: {},
              reported: {},
              issues: 0,
              recordedAt: new Date(recordedAt.getTime() + (recorded ?? 1000)),
            });
          const r = await riskStateAt(tx, "live", T);
          out = r.state === "unknown" ? r.reason : r.state;
        });
        return out;
      };
      const [m, seen] = ["matched", T - HOUR];
      assert.equal(await state([T - 2 * HOUR], [[seen, m]]), "none active");
      // ninety days old, and from before the only event
      assert.match(await state([T - HOUR], [[T - 90 * DAY, m]]), /more than 26 hours ago/);
      assert.match(await state([T - 100 * DAY], [[T - 90 * DAY, m]]), /more than 26 hours ago/);
      assert.equal(await state([T - 2 * DAY], [[T - 26 * HOUR, m]]), "none active");
      assert.match(await state([T - 2 * DAY], [[T - 26 * HOUR - 1, m]]), /more than 26 hours/);
      // recent, but before an event, or before an event was entered for an earlier time
      const missed = /ledger events since it was last matched/;
      assert.match(await state([T - 2 * HOUR, T - 1000], [[seen, m]]), missed);
      assert.match(await state([T - 2 * HOUR], [[seen, m, -1000]]), missed);
      assert.match(await state([T - 2 * HOUR], []), /never reconciled/);
      assert.match(
        await state(
          [T - 2 * HOUR],
          [
            [seen, m],
            [T - 1000, "issues"],
          ],
        ),
        /issues/,
      );
      // a run dated after as_of confirms nothing at as_of
      assert.match(await state([T - 2 * HOUR], [[T + HOUR, m]]), /never reconciled/);
    });

    void it("one account type through the whole call: a request that turns from paper to live is read as paper", async () => {
      await undone(async (tx) => {
        await createAccount(tx, vault, {
          id: "live-a5",
          type: "live",
          venue: "polymarket",
          currency: "USD",
          label: "Live",
        });
        let asked = 0;
        const req = {
          get accountType(): "paper" | "live" {
            asked += 1;
            return asked === 1 ? "paper" : "live";
          },
          candidates: [REF],
        };
        const a = await optimizeAllocation(tx, req);
        assert.deepEqual([a.status, a.accountType, asked], ["no_action", "paper", 1]);
        assert.equal(a.comparison.current.positions, 1, "the paper account's holding");
      });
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
      // the drawdown shown is measured from the stored peak, not from today's capital
      assert.ok(Math.abs(c.current.drawdown.nowPct - r.drawdownPct) < 1e-4);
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
