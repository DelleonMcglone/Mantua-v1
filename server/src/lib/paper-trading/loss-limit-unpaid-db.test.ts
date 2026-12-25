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
import { eventRevisions } from "../../db/schema/event-revisions.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import { getSpec } from "../contract-spec/store.ts";
import { appendEvents, eventsOf } from "../ledger/store.ts";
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

const GAMES = testWipe(
  [
    "canonical_games",
    "event_revisions",
    "event_line_history",
    "market_rule_snapshots",
    "resolutions",
    "resolution_reviews",
    "events",
    "leagues",
    "sports",
  ],
  {
    cascade: true,
  },
);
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

    /** The game is in the schedule and the live feed; `at`, when given, is when its final score is stored. */
    const game = async (won: boolean, at: number | null, startsAt = T) => {
      const spec = (await getSpec(db, CID, Date.parse("2027-06-01")))?.spec;
      const o = spec?.identity.outcome;
      const gameId = spec?.identity.canonicalGameId;
      const { homeTeamKey, awayTeamKey } = spec?.identity ?? {};
      assert.ok(gameId && homeTeamKey && awayTeamKey && o?.kind === "winner");
      const home = (o.teamKey === homeTeamKey) === won;
      const score = { homeScore: home ? 30 : 10, awayScore: home ? 10 : 30 };
      const kickoffAt = new Date(startsAt);
      await db.insert(canonicalGames).values({
        gameId,
        season: 2026,
        week: 13,
        seasonType: "REG",
        homeTeamKey,
        awayTeamKey,
        kickoffAt,
        ...score,
      });
      if (at === null) return;
      const [sport] = await db
        .insert(schema.sports)
        .values({ slug: "football", name: "Football" })
        .returning();
      const [league] = await db
        .insert(schema.leagues)
        .values({ sportId: sport.id, slug: "nfl", name: "NFL" })
        .returning();
      // the feed lists the teams the other way round: the score follows the team
      const [event] = await db
        .insert(schema.events)
        .values({
          leagueId: league.id,
          provider: "test",
          providerEventId: "1",
          homeTeam: "A",
          awayTeam: "B",
          homeTeamKey: awayTeamKey,
          awayTeamKey: homeTeamKey,
          startsAt: kickoffAt,
        })
        .returning();
      const row = { eventId: event.id, provider: "test", startsAt: kickoffAt };
      const seen = (t: number) => ({ observedAt: new Date(t), availableAt: new Date(t) });
      await db.insert(eventRevisions).values([
        { ...row, ...seen(at - 3 * HOUR), status: "in_progress", contentHash: "a" },
        {
          ...row,
          ...seen(at),
          status: "final",
          homeScore: score.awayScore,
          awayScore: score.homeScore,
          contentHash: "b",
        },
      ]);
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
        await game(true, T + 6.5 * MIN);
        assert.equal((await used(T + 7 * MIN))[0], 400);
        await lose("paper-a", 700, T + DAY);
        assert.equal((await used(T + DAY + MIN))[0], 700);
        await market(db, T + DAY + 2 * MIN, "closed");
        await paid(T + DAY + 3 * MIN, "1");
        assert.deepEqual(await used(T + DAY + 5 * MIN), [200, 600, 600]);
        assert.equal((await used(T + 2 * DAY))[0], 0);
      });

    for (const [name, leave] of [
      ["a buyer", (t: number) => unsold(t, null)],
      // the book is only left to go stale
      ["the feed", () => Promise.resolve()],
    ] as const)
      void it(`when ${name} comes back at yesterday's price, the old gain hides no new loss, day after day`, async () => {
        await winning(400);
        for (const day of [1, 2, 3]) {
          await leave(T + (day - 1) * DAY + HOUR);
          assert.equal((await used(T + (day - 1) * DAY + 8 * HOUR))[0], 400);
          await priced(T + day * DAY, "0.90");
          await lose("paper-a", 400, T + day * DAY + 1000);
          assert.equal((await used(T + day * DAY + MIN))[0], 400, `day ${String(day)}`);
        }
        // a rise since the day began is that day's gain
        await priced(T + 3 * DAY + 2 * MIN, "0.95");
        assert.equal((await used(T + 3 * DAY + 3 * MIN))[0], 348);
        // the rest of it counts once, when it is paid
        await market(db, T + 4 * DAY, "closed");
        await lose("paper-a", 1000, T + 4 * DAY + 1000);
        await paid(T + 4 * DAY + 2000, "1");
        assert.equal((await used(T + 4 * DAY + 2 * MIN))[0], 500);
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
        await game(false, boundary + HOUR / 2, boundary - 4 * HOUR);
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

    void it("a loss known from the score counts on the day the score was stored, and not again", async () => {
      const midnight = Date.parse("2026-12-03T00:00:00Z");
      await closedBefore(midnight, 1000);
      await game(false, midnight - 10 * MIN, midnight - 4 * HOUR);
      assert.ok((await used(midnight - 20 * MIN))[0] < 50);
      assert.deepEqual((await limits(midnight - MIN))[0], {
        used: 500,
        limit: 300,
        status: "breached",
      });
      // still unpaid: the next days' limits are a share of what was left, and lose nothing more
      for (const t of [midnight + HOUR, midnight + DAY + HOUR])
        assert.deepEqual(await limits(t), [
          { used: 0, limit: 285, status: "ok" },
          { used: 500, limit: 600, status: "warning" },
          { used: 500, limit: 1500, status: "ok" },
        ]);
      await paid(midnight + DAY + 2 * HOUR, "0");
      assert.deepEqual(await used(midnight + DAY + 3 * HOUR), [0, 500, 500]);
    });

    void it("a score with no record of when it was stored counts once, when the payout is", async () => {
      const midnight = Date.parse("2026-12-03T00:00:00Z");
      await closedBefore(midnight, 1000);
      await game(false, null, midnight - 4 * HOUR);
      assert.ok((await used(midnight - MIN))[0] < 50);
      assert.equal((await used(midnight + HOUR))[0], 0);
      await paid(midnight + 2 * HOUR, "0");
      const [day, ...rest] = await used(midnight + 3 * HOUR);
      assert.ok(day > 450);
      assert.deepEqual(rest, [500, 500]);
    });

    void it("a gain counted yesterday is no loss today when the buyers leave, but a real fall is", async () => {
      await winning(0.01);
      await priced(T + 8 * HOUR + 58 * MIN, "0.90");
      assert.equal((await used(T + 9 * HOUR - MIN))[0], 0);
      await unsold(T + 10 * HOUR, null);
      assert.equal((await used(T + 10 * HOUR + MIN))[0], 0);
      await unsold(T + 11 * HOUR, "0.20");
      const [day, week] = await used(T + 11 * HOUR + MIN);
      assert.deepEqual([day, week], [696, 300]);
      await market(db, T + 12 * HOUR, "closed");
      await paid(T + DAY + 10 * HOUR, "0");
      assert.deepEqual(await used(T + DAY + 11 * HOUR), [200, 500, 500]);
    });

    void it("whatever happens to a position, its days, weeks and seasons add up to its result", async () => {
      let seed = 20261224;
      const rand = () => {
        seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
      };
      const pick = <X>(xs: readonly X[]): X => xs[Math.floor(rand() * xs.length)];
      for (let n = 0; n < 24; n++) {
        await db.execute(WIPE);
        await db.execute(GAMES);
        // across a week's start (Tuesday 08:00), or a season's as well
        const first = Date.parse(n % 2 ? "2026-12-07T00:00:00Z" : "2027-02-27T00:00:00Z");
        const at = (day: number, hour: number) => first + day * DAY + hour * HOUR;
        const log: string[] = [];
        await seedContract(db, first - DAY);
        await open("paper-a", "1000000", first);
        const trade = async (side: "buy" | "sell", quantity: number, price: number, t: number) => {
          log.push(`${side} ${String(quantity)} at ${String(price)}`);
          const amount = Math.round(quantity * price * 1e6) / 1e6;
          await add({
            accountId: "paper-a",
            type: "fill",
            contractId: CID,
            side,
            quantity,
            price,
            amount: side === "buy" ? -amount : amount,
            venueTime: t,
          });
        };
        let quantity = 1000;
        await priced(at(0, 1), "0.50");
        await trade("buy", quantity, 0.5, at(0, 1) + MIN);
        const payout = pick(["0", "0", "0.5", "1"]);
        const closes = 1 + Math.floor(rand() * 2);
        const stored = closes + Math.floor(rand() * 2);
        const booked = stored + Math.floor(rand() * 2);
        const refunded = rand() < 0.2;
        if (payout !== "0.5" && !refunded && rand() < 0.7)
          await game(payout === "1", at(closes, 23), at(closes, 18));
        const days: number[] = [];
        const read = async (t: number, index: number, elsewhere: number) =>
          elsewhere - ((await limits(t))[index]?.used ?? 0);
        const weeks: number[] = [];
        const seasons: number[] = [];
        const boundary = n % 2 ? 1 : 3; // the Tuesday
        for (let day = 0; day < 6; day++) {
          let traded = day === 0;
          await add({ accountId: "paper-a", type: "fee", amount: -5000, venueTime: at(day, 0.5) });
          if (day <= closes)
            for (const hour of [2, 5, 10, 14]) {
              if (day === boundary && hour === 10)
                weeks.push(await read(at(day, 8) - 1, 1, 5000 * (day + 1)));
              const what = pick(["price", "price", "none", "none both", "buy", "sell", "quiet"]);
              const price = Math.round(5 + rand() * 90) / 100;
              log.push(`day ${String(day)} ${String(hour)}h ${what} ${String(price)}`);
              if (what === "quiet") continue;
              await (what === "none" || what === "none both"
                ? unsold(at(day, hour), what === "none" ? "0.97" : null)
                : priced(at(day, hour), String(price)));
              if (what === "buy" || what === "sell") {
                const q = what === "buy" ? 300 : Math.floor(quantity * 0.4);
                await trade(what, q, price, at(day, hour) + MIN);
                quantity += what === "buy" ? q : -q;
                traded = true;
              }
            }
          else if (day === boundary) weeks.push(await read(at(day, 8) - 1, 1, 5000 * (day + 1)));
          if (day === closes) await market(db, at(day, 20), "closed");
          const live = day < closes && rand() < 0.5;
          if (live) await priced(at(day, 24) - MIN, "0.70");
          if (day === stored && !refunded) await settle(db, at(day, 23.5), payout);
          const change = await read(at(day, 24) - 1, 0, 5000);
          log.push(`day ${String(day)} ends ${live ? "with a price" : ""}: ${String(change)}`);
          // no price and no payout: the position offsets nothing
          if (!live && !traded && (day < stored || refunded) && day !== booked + 1)
            assert.ok(change <= 0, log.join("\n"));
          days.push(change);
          if (day === 1 && n % 2 === 0) seasons.push(await read(at(2, 0) - 1, 2, 10_000));
          if (day === booked) {
            if (refunded)
              await add({
                accountId: "paper-a",
                type: "refund",
                contractId: CID,
                quantity,
                amount: quantity / 2,
                venueTime: at(day + 1, 1),
              });
            else await runPaperEngine(db, vault, "live_paper", at(day + 1, 1));
          }
          // the venue corrects what it paid
          if (day === booked + 1 && day < 5 && !refunded && n % 3 === 0) {
            const e = (await eventsOf(db, "paper-a")).find((x) => x.type === "settlement");
            assert.ok(e, log.join("\n"));
            const again = {
              accountId: "paper-a",
              type: "settlement" as const,
              contractId: CID,
              quantity,
              venueTime: at(day + 1, 2),
            };
            await add({ ...again, amount: -e.amount, reverses: e.id });
            await add({ ...again, amount: quantity * 0.5 });
          }
        }
        const amounts = (await eventsOf(db, "paper-a")).filter((e) => e.contractId === CID);
        const result = amounts.reduce((x, e) => x + e.amount, 0);
        weeks.push(await read(at(6, 0) - 1, 1, 5000 * (5 - boundary)));
        seasons.push(await read(at(6, 0) - 1, 2, n % 2 ? 30_000 : 20_000));
        for (const xs of [days, weeks, seasons]) {
          const whole = xs.reduce((x, y) => x + y, 0);
          assert.ok(
            Math.abs(whole - result) <= xs.length,
            `run ${String(n)}: ${String(xs)} is not ${String(result)}\n${log.join("\n")}`,
          );
        }
      }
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
