/**
 * SF-017: a loss counts against the day's, week's and season's loss limits
 * while its position has no buyers, or its market has closed and not paid,
 * in the period it was learned in, however late a score or payout is stored
 * or booked, and in no period's limits too little. Through the real path:
 * ledger, marks, P&L, risk status and the pre-trade checks.
 */

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import { getSpec } from "../contract-spec/store.ts";
import { appendEvents } from "../ledger/store.ts";
import type { NewEvent } from "../ledger/types.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { micro } from "../pnl/dec.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { createPaperAccount, resetPaperAccount } from "./accounts.ts";
import {
  book,
  CID,
  heartbeat,
  seedContract,
  settle,
  status as market,
  WIPE,
} from "./paper-db-fake.ts";
import { testWipe } from "../test-wipe.ts";
import { placeOrder } from "./place.ts";
import { confirmedPreview } from "./preview-fixture.ts";
import { runPaperEngine } from "./tick.ts";
import type { OrderRequest } from "./types.ts";

const GAMES = testWipe(["canonical_games"], { cascade: true });
const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
/** A Wednesday: the days after it are in the same NFL week. */
const T = Date.parse("2026-12-02T15:00:00Z");
const DAY = 86_400_000;
const MIN = 60_000;
const HOUR = 60 * MIN;

void describe(
  "loss limits and positions that wait to be paid or have no buyers",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const open = (id: string, capital: string, at: number) =>
      createPaperAccount(db, vault, {
        id,
        mode: "live_paper",
        strategy: id,
        capital: micro(capital),
        venue: "polymarket",
        at,
      });
    const add = (
      e: Pick<NewEvent, "accountId" | "type" | "amount" | "venueTime"> & Partial<NewEvent>,
    ) =>
      appendEvents(db, vault, [
        {
          venue: "polymarket",
          contractId: null,
          side: null,
          quantity: null,
          price: null,
          currency: "USD",
          source: "paper",
          venueRecordId: null,
          reverses: null,
          estimated: false,
          note: "test",
          links: null,
          ...e,
        },
      ]);
    const lose = (accountId: string, amount: number, venueTime: number) =>
      add({ accountId, type: "fee", amount: -amount, venueTime });
    /** Buys contracts of the seeded market at 0.50. */
    const holds = (accountId: string, quantity: number, venueTime: number) =>
      add({
        accountId,
        type: "fill",
        contractId: CID,
        side: "buy",
        quantity,
        price: 0.5,
        amount: -quantity / 2,
        venueTime,
      });
    const priced = async (t: number, bid: string) => {
      await book(db, t, [[bid, "90000"]], [["0.99", "90000"]]);
      await heartbeat(db, t);
    };
    const unsold = async (t: number, ask: string | null) => {
      await book(db, t, [], ask === null ? [] : [[ask, "90000"]]);
      await heartbeat(db, t);
    };
    const paid = async (t: number, payout: "0" | "1") => {
      await settle(db, t, payout);
      await runPaperEngine(db, vault, "live_paper", t + MIN);
    };
    /** The market settled at one time and its payout was stored at a later one. */
    const settledLate = async (settledAt: number, storedAt: number, payout: "0" | "1") => {
      await settle(db, storedAt, payout);
      await db.update(contractSettlements).set({ settledAt: new Date(settledAt) });
    };
    /** The day, week and season: dollars used, dollars allowed, status. */
    const limits = async (t: number) => {
      const s = await riskStatusAt(db, "paper", t, t);
      return ["daily", "NFL-week", "season"].map((n) => {
        const l = s.limits.find((x) => x.limit === `${n} loss limit`);
        assert.ok(l);
        return { used: Math.round(l.usedUsd), limit: Math.round(l.limitUsd), status: l.status };
      });
    };
    const used = async (t: number) => (await limits(t)).map((l) => l.used);

    /** 10,000 dollars, 1,000 contracts bought for 500, now sold for no more than 0.01. */
    const fallen = async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.50");
      await holds("paper-a", 1000, T + 2 * MIN);
      await priced(T + 3 * MIN, "0.01");
    };

    /** The final score is stored: the held team has lost, or won. */
    const scored = async (won: boolean) => {
      const spec = (await getSpec(db, CID, Date.parse("2027-06-01")))?.spec;
      const o = spec?.identity.outcome;
      const gameId = spec?.identity.canonicalGameId;
      const { homeTeamKey, awayTeamKey } = spec?.identity ?? {};
      assert.ok(gameId && homeTeamKey && awayTeamKey && o?.kind === "winner");
      const home = (o.teamKey === homeTeamKey) === won;
      await db.insert(canonicalGames).values({
        gameId,
        season: 2026,
        week: 13,
        seasonType: "REG",
        homeTeamKey,
        awayTeamKey,
        kickoffAt: new Date(T),
        homeScore: home ? 30 : 10,
        awayScore: home ? 10 : 30,
      });
    };
    /** 10,000 dollars and contracts bought and still sold at 0.50; the market closes an hour before `boundary`. */
    const closedBefore = async (boundary: number, quantity: number) => {
      const t = boundary - 5 * HOUR;
      await seedContract(db, t - DAY);
      await open("paper-a", "10000", t);
      await priced(t + MIN, "0.50");
      await holds("paper-a", quantity, t + 2 * MIN);
      await market(db, boundary - HOUR, "closed");
    };

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
    });
    beforeEach(async () => {
      await db.execute(WIPE);
      await db.execute(GAMES);
    });
    after(async () => {
      await db.execute(WIPE);
      await db.execute(GAMES);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    for (const [name, change] of [
      ["the book empties", (t: number) => unsold(t, "0.99")],
      ["the book empties on both sides", (t: number) => unsold(t, null)],
      ["the market closes", (t: number) => market(db, t, "closed")],
    ] as const)
      void it(`a breached limit stays breached when ${name}, and when it is paid nothing`, async () => {
        await fallen();
        const before = await limits(T + 4 * MIN);
        assert.equal(before[0]?.status, "breached");
        await change(T + 5 * MIN);
        assert.deepEqual(await limits(T + 6 * MIN), before);
        await market(db, T + 7 * MIN, "closed");
        await paid(T + 8 * MIN, "0");
        assert.deepEqual(await limits(T + 10 * MIN), [
          { used: 500, limit: 300, status: "breached" },
          { used: 500, limit: 600, status: "warning" },
          { used: 500, limit: 1500, status: "ok" },
        ]);
      });

    void it("a new buy is still refused once the book has emptied", async () => {
      await fallen();
      await unsold(T + 5 * MIN, "0.60");
      const o: OrderRequest = {
        accountId: "paper-a",
        contractId: CID,
        side: "buy",
        kind: "limit",
        quantity: micro("100"),
        limitPrice: micro("0.35"),
        tif: "GTC",
        expiresAt: null,
        links: null,
        previewId: null,
      };
      const t = T + 5 * MIN + 1000;
      const p = await placeOrder(
        db,
        { ...o, previewId: await confirmedPreview(db, o, t) },
        t,
        "live_paper",
      );
      assert.equal(p.state, "rejected");
      assert.match(p.reasons.join("; "), /the daily loss limit is breached/);
    });

    void it("counts it at what it is offered at, when that is less than its last value", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.50");
      await holds("paper-a", 1000, T + 2 * MIN);
      await unsold(T + 3 * MIN, "0.02");
      assert.deepEqual((await limits(T + 4 * MIN))[0], {
        used: 480,
        limit: 300,
        status: "breached",
      });
    });

    void it("a loss is counted on the day it was made, and only the rest of it when it is paid", async () => {
      await fallen();
      await market(db, T + 5 * MIN, "closed");
      const [first, week, season] = await used(T + 6 * MIN);
      assert.ok(first > 480, String(first));
      const next = await limits(T + DAY);
      assert.equal(next[0]?.used, 0);
      assert.deepEqual([next[1]?.used, next[2]?.used], [week, season]);
      await paid(T + DAY + MIN, "0");
      const [day, ...rest] = await used(T + DAY + 3 * MIN);
      assert.equal(day, 500 - week);
      assert.deepEqual(rest, [500, 500]);
    });

    void it("the next day's limits are a share of what was left, not of the cost", async () => {
      await fallen();
      await market(db, T + 5 * MIN, "closed");
      const [day] = await used(T + 6 * MIN);
      assert.ok(day > 480, String(day));
      assert.equal((await limits(T + DAY))[0]?.limit, Math.round((10_000 - day) * 0.03));
    });

    /** 1,000 contracts bought for 500 that could be sold for more, and a loss made elsewhere. */
    const winning = async (elsewhere: number) => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await lose("paper-a", elsewhere, T + 1000);
      await priced(T + MIN, "0.50");
      await holds("paper-a", 1000, T + 2 * MIN);
      await priced(T + 3 * MIN, "0.90");
    };

    for (const [name, change] of [
      ["nobody buys", (t: number) => unsold(t, null)],
      ["whose market has closed", (t: number) => market(db, t, "closed")],
    ] as const)
      void it(`the gain of a winner ${name} offsets no loss until it is paid, and then once`, async () => {
        await winning(400);
        // it can be sold: unrealized P&L, which the policy counts
        assert.deepEqual(await used(T + 4 * MIN), [5, 5, 5]);
        await change(T + 5 * MIN);
        assert.deepEqual((await limits(T + 6 * MIN))[0], {
          used: 400,
          limit: 300,
          status: "breached",
        });
        await scored(true);
        assert.equal((await used(T + 7 * MIN))[0], 400);
        await lose("paper-a", 700, T + DAY);
        assert.equal((await used(T + DAY + MIN))[0], 700);
        await market(db, T + DAY + 2 * MIN, "closed");
        await paid(T + DAY + 3 * MIN, "1");
        assert.deepEqual(await used(T + DAY + 5 * MIN), [200, 600, 600]);
        assert.equal((await used(T + 2 * DAY))[0], 0);
      });

    void it("the gain counts again, once, when it can be sold again", async () => {
      await winning(0.01);
      await unsold(T + 4 * MIN, null);
      await lose("paper-a", 1000, T + 5 * MIN);
      assert.equal((await used(T + 6 * MIN))[0], 1000);
      await priced(T + DAY, "0.90");
      await lose("paper-a", 1000, T + DAY + MIN);
      const [day, week] = await used(T + DAY + 2 * MIN);
      assert.deepEqual([day, week], [605, 1605]);
    });

    for (const [name, boundary, quantity, index, limit] of [
      ["midnight", Date.parse("2026-12-03T00:00:00Z"), 1000, 0, 300],
      ["the start of an NFL week", Date.parse("2026-12-08T08:00:00Z"), 1400, 1, 600],
      ["the start of a season", Date.parse("2027-03-01T00:00:00Z"), 3200, 2, 1500],
    ] as const) {
      const lost = quantity / 2;
      /** What the period before counted: the fee to sell, and nothing of the loss itself. */
      const unhurt = async (t = boundary - MIN) => {
        const l = (await limits(t))[index];
        assert.ok(l.used < lost / 10, JSON.stringify(l));
        return l.used;
      };
      const breached = async (t: number, before: number) => {
        const l = (await limits(t))[index];
        assert.ok(
          Math.abs(l.used - (lost - before)) <= 1,
          `${JSON.stringify(l)}, before ${String(before)}`,
        );
        assert.ok(l.limit <= limit);
        assert.equal(l.status, "breached");
      };
      void it(`a score stored after ${name} does not move the loss into the period before`, async () => {
        await closedBefore(boundary, quantity);
        const before = await unhurt();
        await scored(false);
        await breached(boundary + HOUR, before);
        await paid(boundary + 2 * HOUR, "0");
        await breached(boundary + 3 * HOUR, before);
      });
      void it(`nor does a payout stored after ${name} for a market settled before it`, async () => {
        await closedBefore(boundary, quantity);
        await market(db, boundary - 30 * MIN, "settled");
        const before = await unhurt();
        await settledLate(boundary - 30 * MIN, boundary + HOUR, "0");
        await breached(boundary + HOUR + MIN / 2, before);
        await runPaperEngine(db, vault, "live_paper", boundary + HOUR + MIN);
        await breached(boundary + 2 * HOUR, before);
      });
      for (const seen of ["closed", "open"])
        void it(`a payout stored before ${name} counts from then, though booked after it (market seen as ${seen})`, async () => {
          await closedBefore(boundary, quantity);
          await market(db, boundary - 30 * MIN, seen);
          await unhurt(boundary - 20 * MIN);
          await settle(db, boundary - 10 * MIN, "0");
          await breached(boundary - 5 * MIN, 0);
          assert.equal((await limits(boundary + 5 * MIN))[index].used, 0);
          await runPaperEngine(db, vault, "live_paper", boundary + 10 * MIN);
          assert.equal((await limits(boundary + 15 * MIN))[index].used, 0);
        });
    }

    void it("a win stored before midnight and booked days later is a gain once: it hides no later loss", async () => {
      const midnight = Date.parse("2026-12-03T00:00:00Z");
      for (const seen of ["closed", "open"]) {
        await db.execute(WIPE);
        await closedBefore(midnight, 1000);
        await market(db, midnight - 30 * MIN, seen);
        await settle(db, midnight - 10 * MIN, "1");
        assert.equal((await limits(midnight - MIN))[0].used, 0);
        await lose("paper-a", 400, midnight + HOUR);
        assert.deepEqual(
          (await limits(midnight + 2 * HOUR)).map((l) => [l.used, l.status]),
          [
            [400, "breached"],
            [0, "ok"],
            [0, "ok"],
          ],
          seen,
        );
        await runPaperEngine(db, vault, "live_paper", midnight + 3 * HOUR);
        assert.equal((await limits(midnight + 4 * HOUR))[0].used, 400);
      }
    });

    void it("a loss known from the score alone counts again each day until its payout is stored, and once in the week", async () => {
      const midnight = Date.parse("2026-12-03T00:00:00Z");
      await closedBefore(midnight, 1000);
      await scored(false);
      for (const t of [midnight - MIN, midnight + HOUR, midnight + DAY + HOUR])
        assert.equal((await limits(t))[0]?.status, "breached", new Date(t).toISOString());
      await paid(midnight + DAY + 2 * HOUR, "0");
      assert.equal((await limits(midnight + DAY + 3 * HOUR))[0]?.status, "breached");
      const [day, week, season] = await used(midnight + 2 * DAY + HOUR);
      assert.deepEqual([day, week, season], [0, 500, 500]);
    });

    void it("each payout is counted exactly once: the days add up to what was won or lost", async () => {
      const midnight = Date.parse("2026-12-03T00:00:00Z");
      const end = (day: number) => midnight + day * DAY - 1;
      // a period does not hold its first millisecond, for any event of the ledger (`pnl/periods.ts`)
      for (const stored of [midnight - 10 * MIN, midnight + 1, midnight + 10 * MIN])
        for (const seen of ["open", "closed", "settled"])
          for (const payout of ["0", "0.5", "1"]) {
            const name = `${payout} stored ${new Date(stored).toISOString()}, seen ${seen}`;
            await db.execute(WIPE);
            await closedBefore(midnight, 1000);
            await market(db, midnight - 30 * MIN, seen);
            // a loss elsewhere each day, so that a gain shows too
            for (const day of [0, 1, 2]) await lose("paper-a", 1000, end(day) - 5 * HOUR);
            const days = [(await used(end(0)))[0]];
            await settle(db, stored, payout);
            if (stored < midnight) days[0] = (await used(end(0)))[0];
            days.push((await used(end(1)))[0]);
            await runPaperEngine(db, vault, "live_paper", midnight + DAY + HOUR);
            const [third, week, season] = await used(end(2));
            const result = Number(payout) * 1000 - 500;
            assert.equal(third, 1000, name);
            assert.ok(
              Math.abs(days[0] + days[1] - (2000 - result)) <= 1,
              `${name}: ${String(days)}`,
            );
            assert.deepEqual([week, season], [3000 - result, 3000 - result], name);
            if (stored < midnight) assert.equal(days[1], 1000, name);
          }
    });

    void it("a void gives the money back: the loss counts until then, and no longer", async () => {
      await fallen();
      await market(db, T + 5 * MIN, "closed");
      assert.equal((await limits(T + 6 * MIN))[0]?.status, "breached");
      await add({
        accountId: "paper-a",
        type: "refund",
        contractId: CID,
        quantity: 1000,
        amount: 500,
        venueTime: T + 7 * MIN,
      });
      assert.deepEqual(await used(T + 8 * MIN), [0, 0, 0]);
    });

    void it("a position left in an archived account counts the same after a reset", async () => {
      await fallen();
      await market(db, T + 5 * MIN, "closed");
      const before = await limits(T + 6 * MIN);
      assert.equal(before[0]?.status, "breached");
      await resetPaperAccount(db, vault, "paper-a", {
        newId: "paper-a2",
        at: T + 7 * MIN,
        note: "test",
        capital: micro("50000"),
      });
      assert.deepEqual(await limits(T + 8 * MIN), before);
      // the next day it gives no capital, so the limit is the new account's alone
      assert.deepEqual((await limits(T + DAY))[0], { used: 0, limit: 1500, status: "ok" });
    });
  },
);
