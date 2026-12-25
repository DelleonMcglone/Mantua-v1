/**
 * Plan B2 — every figure of the portfolio change, worked out a second time
 * here from the fills alone and compared, on portfolios in a real Postgres
 * (only when VENUE_TEST_DATABASE_URL is set). Nothing of
 * `lib/portfolio-intel` is used on this side: the games are independent
 * (the stored correlation is zero), so every combination of results is
 * listed with its probability. Then what a settlement really does to the
 * risk policy's drawdown, and what the notes say when something is left
 * out. Every case is rolled back.
 */

import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import { eq, inArray } from "drizzle-orm";
import type pgTypes from "pg";

const url = process.env["VENUE_TEST_DATABASE_URL"];
process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] = url ?? "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { db } = await import("../../db/client.ts");
const schema = await import("../../db/schema/index.ts");
const { consensusProbabilities } = await import("../../db/schema/odds-snapshots.ts");
const { simOrderEvents, simOrders } = await import("../../db/schema/paper-trading.ts");
const { TIE_RATE } = await import("../contract-spec/rates.ts");
const { buy, ev, fee, sell } = await import("../ledger/ledger-fake.ts");
const { appendEvents } = await import("../ledger/store.ts");
const { vaultFrom } = await import("../ledger/vault.ts");
const { createPaperAccount, resetPaperAccount } = await import("../paper-trading/accounts.ts");
const { book, CID, heartbeat, seedContract, settle, status, WIPE } =
  await import("../paper-trading/paper-db-fake.ts");
const { micro } = await import("../pnl/dec.ts");
const { paperChangeReport } = await import("../portfolio-intel/change-report.ts");
const { riskStatusAt } = await import("../risk/status-read.ts");
type AvailableReport = import("../portfolio-intel/change-report.ts").AvailableReport;
type NewEvent = import("../ledger/types.ts").NewEvent;
type Tx = typeof db;

const pg = (await import("pg")).default;
const vault = vaultFrom(Buffer.alloc(32, 43).toString("base64"));
const HOUR = 3_600_000;
const T = Date.parse("2026-11-29T15:00:00Z");
const A = "paper-fig-a";
const START = 10_000;

/** Three games, two of them with the same team, and a contract on a side of each. */
const GAMES = {
  g1: { id: "2026_12_MIA_BUF", home: "nfl:BUF", away: "nfl:MIA", week: 12, pHome: 0.6 },
  g2: { id: "2026_13_BUF_NYJ", home: "nfl:NYJ", away: "nfl:BUF", week: 13, pHome: 0.35 },
  g3: { id: "2026_13_DEN_KC", home: "nfl:KC", away: "nfl:DEN", week: 13, pHome: 0.7 },
} as const;
type Game = keyof typeof GAMES;
const CONTRACTS: Record<string, { game: Game; side: "home" | "away" }> = {
  [CID]: { game: "g1", side: "away" },
  "fig-g1-home": { game: "g1", side: "home" },
  "fig-g2-away": { game: "g2", side: "away" },
  "fig-g3-home": { game: "g3", side: "home" },
};
const BID = 0.49;
const ASK = 0.5;
const DEPTH = 2000;
/** The venue's taker fee a contract: 5% of price × (1 − price). */
const feeAt = (p: number): number => 0.05 * p * (1 - p);

/** One holding as the test knows it: what was paid, and nothing else. */
interface Held {
  account: string;
  contract: string;
  quantity: number;
  paid: number;
}
const round = (x: number, places: number): number =>
  (Math.sign(x) * Math.round(Math.abs(x) * 10 ** places + 1e-7)) / 10 ** places + 0;

/** What a contract pays when its game ends: a tie pays half. */
const pays = (contract: string, result: string): number =>
  result === "tie" ? 0.5 : CONTRACTS[contract].side === result ? 1 : 0;

/** Every shown figure for some holdings, by listing every combination of results. */
function byHand(held: readonly Held[], cash: number, equity: number, peak: number) {
  const games = [...new Set(held.map((h) => CONTRACTS[h.contract].game))];
  const paid = held.reduce((a, h) => a + h.paid, 0);
  const pnlOf = (g: Game, result: string) =>
    held
      .filter((h) => CONTRACTS[h.contract].game === g)
      .reduce((a, h) => a + h.quantity * pays(h.contract, result) - h.paid, 0);
  const t = TIE_RATE.regularSeason.rate;
  let all: { p: number; x: number }[] = [{ p: 1, x: 0 }];
  for (const g of games) {
    const h = GAMES[g].pHome;
    const results = [
      ["home", h * (1 - t)],
      ["tie", t],
      ["away", (1 - h) * (1 - t)],
    ] as const;
    all = all.flatMap((o) => results.map(([r, p]) => ({ p: o.p * p, x: o.x + pnlOf(g, r) })));
  }
  all.sort((a, b) => a.x - b.x);
  let left = 0.05;
  let tail = 0;
  let badWeek = 0;
  for (const o of all) {
    if (left <= 1e-12) break;
    const p = Math.min(o.p, left);
    tail += p * o.x;
    left -= p;
    badWeek = o.x;
  }
  const loss = (x: number) => Math.max(-x, 0);
  const worst = games.map((g) =>
    loss(Math.min(...["home", "tie", "away"].map((r) => pnlOf(g, r)))),
  );
  const worstAll = -games.reduce(
    (a, g) => a + Math.min(...["home", "tie", "away"].map((r) => pnlOf(g, r))),
    0,
  );
  const sum = worst.reduce((a, x) => a + x, 0);
  // cash and what was paid; the equity once the games are over is this plus the P&L
  const base = cash + paid;
  const high = Math.max(peak, equity);
  return {
    positions: new Set(held.map((h) => h.contract)).size,
    cost: round(paid, 2),
    worst_case: round(Math.max(worstAll, 0), 2),
    worst_case_share: round(Math.max(worstAll, 0) / base, 4),
    bad_week: round(loss(badWeek), 2),
    bad_week_share: round(loss(badWeek) / base, 4),
    shortfall: loss(tail / 0.05),
    loss_chance: all.filter((o) => o.x < -1e-9).reduce((a, o) => a + o.p, 0),
    expected: round(
      all.reduce((a, o) => a + o.p * o.x, 0),
      2,
    ),
    drawdown_bad_week: round(Math.max((high - (base + Math.min(badWeek, 0))) / high, 0), 4),
    largest_game: sum > 0 ? round(Math.max(...worst) / sum, 4) : 0,
    effective_bets: sum > 0 ? round(1 / worst.reduce((a, x) => a + (x / sum) ** 2, 0), 4) : 0,
  } as Record<string, number>;
}
/** The two that are averages over simulated weeks may differ by the simulation's own error. */
const SAMPLED = new Map([
  ["shortfall", 0.04],
  ["loss_chance", 0.02],
]);

void describe(
  "the portfolio change's figures, worked out twice (plan B2)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    let lock: pgTypes.PoolClient | null = null;
    const ids = Object.values(GAMES).map((g) => g.id);
    const freeze = (now: number) => {
      mock.timers.reset();
      mock.timers.enable({ apis: ["Date"], now });
    };
    const clean = async () => {
      await db.execute(WIPE);
      await db
        .delete(consensusProbabilities)
        .where(inArray(consensusProbabilities.canonicalGameId, ids));
      await db.delete(schema.canonicalGames).where(inArray(schema.canonicalGames.gameId, ids));
    };
    /** The seeded contract again, on another game or side. */
    const another = async (contractId: string) => {
      const { game, side } = CONTRACTS[contractId];
      const g = GAMES[game];
      const { venueContracts: c, venueContractMappings: m, contractSpecVersions: v } = schema;
      const [c0] = await db.select().from(c).where(eq(c.contractId, CID));
      const [m0] = await db.select().from(m).where(eq(m.contractId, CID));
      const [v0] = await db.select().from(v).where(eq(v.contractId, CID));
      const outcome = { kind: "winner", teamKey: g[side] };
      const spec = structuredClone(v0.spec) as { identity: Record<string, unknown> };
      Object.assign(spec.identity, {
        contractId,
        canonicalGameId: g.id,
        homeTeamKey: g.home,
        awayTeamKey: g.away,
        outcome,
      });
      await db.insert(c).values({ ...c0, contractId, marketId: `m-${contractId}` });
      const { id: _m, ...mapping } = m0 as typeof m0 & { id?: number };
      await db.insert(m).values({ ...mapping, contractId, canonicalGameId: g.id, outcome });
      const { id: _v, ...version } = v0;
      await db.insert(v).values({ ...version, contractId, spec });
      await db.insert(schema.venueContractStatus).values({
        venue: "polymarket",
        contractId,
        status: "open",
        observedAt: new Date(T - 1000),
        termsEffectiveDate: c0.termsEffectiveDate,
      });
      await db.insert(schema.venueBookSnapshots).values({
        venue: "polymarket",
        contractId,
        marketId: `m-${contractId}`,
        venueTs: new Date(T - 1000),
        receivedAt: new Date(T - 1000),
        source: "stream",
        bids: [[String(BID), String(DEPTH)]],
        asks: [[String(ASK), String(DEPTH)]],
        termsEffectiveDate: c0.termsEffectiveDate,
      });
    };
    const undone = async (f: (tx: Tx) => Promise<void>) => {
      const undo = new Error("rolled back");
      freeze(T);
      await assert.rejects(
        db.transaction(async (t) => {
          await f(t as unknown as Tx);
          throw undo;
        }),
        (e: unknown) => {
          if (e !== undo) throw e;
          return true;
        },
      );
    };
    const account = (
      tx: Tx,
      id: string,
      capital = START,
      mode: "live_paper" | "replay" = "live_paper",
    ) =>
      createPaperAccount(tx, vault, {
        id,
        mode,
        strategy: "fig",
        capital: micro(String(capital)),
        venue: "polymarket",
        at: T - 5000,
      });
    let n = 0;
    const post = (tx: Tx, events: NewEvent[]) => appendEvents(tx, vault, events);
    /** Buys in the ledger, with the fee, and the holding the test keeps for itself. */
    const hold = async (
      tx: Tx,
      contract: string,
      quantity: number,
      price: number,
      accountId = A,
      orderId?: number,
    ): Promise<Held> => {
      n += 1;
      const at = { accountId, venueTime: T - 2500, venueRecordId: `f${String(n)}` };
      const charge = round(quantity * feeAt(price), 6);
      await post(tx, [
        buy(contract, quantity, price, {
          ...at,
          amount: -round(quantity * price, 6),
          ...(orderId === undefined
            ? {}
            : {
                source: "paper" as const,
                links: {
                  paper: { orderId: String(orderId), mode: "live_paper", settingsVersion: 1 },
                },
              }),
        }),
        fee(contract, "buy", -charge, { ...at, venueRecordId: `f${String(n)}-fee` }),
      ]);
      return { account: accountId, contract, quantity, paid: quantity * price + charge };
    };
    const report = async (
      tx: Tx,
      add: { contract: string; contracts: number }[] = [],
    ): Promise<AvailableReport> => {
      const c = await paperChangeReport(tx, {
        add: add.map((x) => ({ contractId: x.contract, side: "yes", contracts: x.contracts })),
        reduce: [],
      });
      assert.ok(c.status === "available", JSON.stringify(c));
      return c;
    };
    /** Compares every row of all three columns, and the ledger's parts, with the hand count. */
    const compare = (
      c: AvailableReport,
      held: readonly Held[],
      add: readonly { contract: string; contracts: number }[],
      o: { cash: number; locked?: number; peak?: number; note: string },
    ) => {
      const value = held.reduce((a, h) => {
        const sold = Math.min(h.quantity, DEPTH);
        return a + sold * (BID - feeAt(BID));
      }, 0);
      const equity = o.cash + value;
      const peak = o.peak ?? START;
      const more = add.map(
        (x): Held => ({
          account: "?",
          contract: x.contract,
          quantity: x.contracts,
          paid: x.contracts * (ASK + feeAt(ASK)),
        }),
      );
      const spent = more.reduce((a, x) => a + x.paid, 0);
      const current = byHand(held, o.cash, equity, peak);
      const proposed = byHand([...held, ...more], o.cash - spent, equity, peak);
      assert.deepEqual(
        c.rows.map((r) => r.key),
        Object.keys(current),
        "every shown figure is worked out here",
      );
      for (const r of c.rows)
        for (const [column, shown, mine] of [
          ["proposed", r.proposed, proposed[r.key]],
          ["current", r.current, current[r.key]],
          ["no action", r.noAction, current[r.key]],
        ] as const) {
          const what = `${o.note}: ${r.key}, ${column}: shown ${String(shown)}, by hand ${String(mine)}`;
          assert.ok(shown !== null, what);
          const slack = SAMPLED.get(r.key);
          if (slack === undefined) assert.ok(Math.abs(shown - mine) < 1e-9, what);
          else {
            const scale = r.unit === "usd" ? Math.max(proposed["worst_case"], 1) : 1;
            assert.ok(Math.abs(shown - mine) <= slack * scale, what);
          }
        }
      const part = new Map(c.ledger.parts.map((x) => [x.name, x.usd]));
      const near = (x: number | undefined, y: number, what: string) => {
        assert.ok(
          x !== undefined && Math.abs(x - y) < 0.0001,
          `${o.note}: ${what} ${String(x)} ${String(y)}`,
        );
      };
      near(c.ledger.equityUsd, equity, "equity");
      near(part.get("locked in resting orders"), o.locked ?? 0, "locked");
      near(part.get("available"), o.cash - (o.locked ?? 0), "available");
      near(part.get("open positions (at value)"), value, "positions");
      near(part.get("unreconciled"), 0, "unreconciled");
    };
    const cashAfter = (held: readonly Held[], capital = START) =>
      capital - held.reduce((a, h) => a + h.paid, 0);

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await clean();
      await seedContract(db, T - 24 * HOUR);
      for (const g of Object.values(GAMES)) {
        const kickoffAt = new Date(T + (g.week === 12 ? 48 : 9 * 24) * HOUR);
        await db.insert(schema.canonicalGames).values({
          gameId: g.id,
          season: 2026,
          week: g.week,
          seasonType: "REG",
          homeTeamKey: g.home,
          awayTeamKey: g.away,
          kickoffAt,
          neutralSite: false,
        });
        await db.insert(consensusProbabilities).values({
          canonicalGameId: g.id,
          asOf: new Date(T - HOUR),
          kickoffAt,
          provider: "the-odds-api",
          aggregateMethod: "median",
          noVigMethod: "proportional",
          homeProb: String(g.pHome),
          awayProb: String(round(1 - g.pHome, 6)),
          bookCount: 9,
          books: [],
        });
      }
      for (const c of Object.keys(CONTRACTS)) if (c !== CID) await another(c);
      await status(db, T - 1000, "open");
      await book(db, T - 1000, [[String(BID), String(DEPTH)]], [[String(ASK), String(DEPTH)]]);
      await heartbeat(db, T - 1000);
      await account(db, A);
    });
    after(async () => {
      mock.timers.reset();
      await clean();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
      await (db as unknown as { $client: pgTypes.Pool }).$client.end();
    });

    void it("nothing held, and one purchase", async () =>
      undone(async (tx) => {
        const add = [{ contract: CID, contracts: 10 }];
        compare(await report(tx, add), [], add, { cash: START, note: "empty" });
      }));

    void it("three games in two accounts, two of them with one team, and more of one contract", async () =>
      undone(async (tx) => {
        await account(tx, "paper-fig-b", 5000);
        const held = [
          await hold(tx, CID, 300, 0.42),
          await hold(tx, "fig-g2-away", 250, 0.61),
          await hold(tx, "fig-g3-home", 180, 0.33, "paper-fig-b"),
        ];
        const add = [{ contract: CID, contracts: 40 }];
        const c = await report(tx, add);
        compare(c, held, add, {
          cash: cashAfter(held, START + 5000),
          peak: START + 5000,
          note: "three games",
        });
        assert.equal(c.accounts, 2);
        // buying more of a contract already held is not another one
        const row = c.rows.find((r) => r.key === "positions");
        assert.deepEqual([row?.proposed, row?.current], [3, 3]);
      }));

    void it("both sides of one game: a tie pays half on each", async () =>
      undone(async (tx) => {
        const held = [await hold(tx, CID, 200, 0.45), await hold(tx, "fig-g1-home", 150, 0.52)];
        const add = [{ contract: "fig-g3-home", contracts: 25 }];
        compare(await report(tx, add), held, add, { cash: cashAfter(held), note: "both sides" });
      }));

    void it("eight holdings of a fraction of a cent: rounded once, when shown", async () =>
      undone(async (tx) => {
        const held: Held[] = [];
        for (let k = 0; k < 8; k += 1)
          held.push(await hold(tx, Object.keys(CONTRACTS)[k % 4], 2.7, 0.503 + k / 1000));
        const c = await report(tx);
        compare(c, held, [], { cash: cashAfter(held), note: "fractions" });
        for (const r of c.rows) assert.equal(r.proposed, r.current, r.key);
      }));

    void it("one contract in two accounts, in different amounts: each by its own mark, one reserve, and the drawdown once lost", async () =>
      undone(async (tx) => {
        await account(tx, "paper-fig-b", 5000);
        // the bids take 2,000: the first is partly exitable by itself, the second is not touched by that
        const held = [
          await hold(tx, CID, 2500, 0.6),
          await hold(tx, CID, 300, 0.31, "paper-fig-b"),
          await hold(tx, "fig-g3-home", 20, 0.4, "paper-fig-b"),
        ];
        const [o] = await tx
          .insert(simOrders)
          .values({
            accountId: "paper-fig-b",
            mode: "live_paper",
            venue: "polymarket",
            contractId: CID,
            side: "buy",
            kind: "limit",
            quantity: "100",
            limitPrice: "0.45",
            tif: "GTC",
            placedAt: new Date(T - 3000),
            settingsVersion: 1,
            checks: { reserve: "46.2375" },
          })
          .returning({ id: simOrders.id });
        await tx.insert(simOrderEvents).values({
          orderId: o.id,
          at: new Date(T - 2500),
          state: "accepted",
          reason: "test",
          filled: "0",
        });
        const add = [{ contract: CID, contracts: 40 }];
        const c = await report(tx, add);
        compare(c, held, add, {
          cash: cashAfter(held, START + 5000),
          locked: 46.2375,
          peak: START + 5000,
          note: "shared contract",
        });
        const row = (k: string) => c.rows.find((r) => r.key === k);
        assert.deepEqual([row("positions")?.proposed, row("positions")?.current], [2, 2]);
        assert.ok(c.notes.some((x) => x.startsWith("1 position(s) are only partly exitable")));
        // both accounts lose the game, the other holding is lost too
        const paidAt = T + 24 * HOUR;
        await post(
          tx,
          held.map((h, k) =>
            ev({
              type: "settlement",
              contractId: h.contract,
              quantity: h.quantity,
              price: 0,
              amount: 0,
              accountId: h.account,
              venueTime: paidAt,
              venueRecordId: `lost-${String(k)}`,
            }),
          ),
        );
        freeze(paidAt + 1000);
        const s = await riskStatusAt(tx, "paper", paidAt + 1000, paidAt + 1000);
        const worst = held.reduce((a, h) => a + h.paid, 0);
        assert.equal(row("worst_case")?.current, round(worst, 2));
        assert.equal(row("bad_week")?.current, round(worst, 2));
        assert.equal(row("drawdown_bad_week")?.current, round(s.drawdown.currentPct, 4));
      }));

    /** A paper order as the engine leaves it, with its latest state and what has filled. */
    const order = async (
      tx: Tx,
      o: {
        quantity: number;
        reserve?: string;
        filled?: number;
        side?: string;
        state?: string;
        accountId?: string;
        mode?: string;
        /** What the fill cost a contract, and its fee, in the order's own fills. */
        fill?: [price: number, fee: number];
      },
    ): Promise<number> => {
      const filled = o.filled ?? 0;
      const row = {
        accountId: o.accountId ?? A,
        mode: o.mode ?? "live_paper",
        contractId: CID,
        side: o.side ?? "buy",
        settingsVersion: 1,
      };
      const [x] = await tx
        .insert(simOrders)
        .values({
          ...row,
          venue: "polymarket",
          kind: "limit",
          quantity: String(o.quantity),
          limitPrice: "0.45",
          tif: "GTC",
          placedAt: new Date(T - 3000),
          checks: o.reserve === undefined ? {} : { reserve: o.reserve },
        })
        .returning({ id: simOrders.id });
      await tx.insert(simOrderEvents).values({
        orderId: x.id,
        at: new Date(T - 2500),
        state: o.state ?? (filled > 0 ? "partially_filled" : "accepted"),
        reason: "test",
        filled: String(filled),
      });
      if (o.fill)
        await tx.insert(schema.simFills).values({
          ...row,
          orderId: x.id,
          seq: 1,
          at: new Date(T - 2500),
          price: String(o.fill[0]),
          quantity: String(filled),
          liquidity: "taker",
          rule: "test",
          fee: String(o.fill[1]),
        });
      return x.id;
    };

    void it("part of a buy filled and the rest is working: only the rest is held back, once", async () =>
      undone(async (tx) => {
        const id = await order(tx, { quantity: 100, reserve: "46.2375", filled: 40 });
        const held = [await hold(tx, CID, 40, 0.45, A, id)];
        const locked = (46.2375 * 60) / 100;
        const c = await report(tx);
        compare(c, held, [], { cash: cashAfter(held), locked, note: "part filled" });
        const said = c.notes[0];
        assert.ok(said.startsWith("1 paper buy order(s) are still working"), said);
        assert.match(said, /"Portfolio impact" section counts them.*here do not.*\$27\.74/);
        await order(tx, { side: "sell", quantity: 10, reserve: "0" });
        assert.ok((await report(tx)).notes.some((x) => /1 paper sell order\(s\)/.test(x)));
        // more held back than there is cash: the ledger does not add up, and nothing is shown
        await order(tx, { quantity: 100, reserve: "20000" });
        const bad = await paperChangeReport(tx, { add: [], reduce: [] });
        assert.ok(bad.status === "unavailable" && /does not reconcile/.test(bad.reason));
      }));

    void it("fills that cost more than their share: what is held back is what the reserve has left", async () =>
      undone(async (tx) => {
        // half filled for 40 of the 46.2375: 6.2375 is left, not the half share of 23.11875
        const id = await order(tx, {
          quantity: 100,
          reserve: "46.2375",
          filled: 50,
          fill: [0.78, 1],
        });
        const held = [await hold(tx, CID, 50, 0.78, A, id)];
        const c = await report(tx);
        compare(c, held, [], { cash: cashAfter(held), locked: 6.2375, note: "dear fills" });
        assert.match(c.notes[0], /\$6\.24/);
      }));

    void it("a replay account's working buy is held back and said like any other", async () =>
      undone(async (tx) => {
        await account(tx, "paper-fig-replay", 1000, "replay");
        const resting = { quantity: 300, reserve: "138.7125" };
        await order(tx, { ...resting, accountId: "paper-fig-replay", mode: "replay" });
        const c = await report(tx);
        compare(c, [], [], {
          cash: START + 1000,
          locked: 138.7125,
          peak: START + 1000,
          note: "replay order",
        });
        assert.match(c.notes[0], /^1 paper buy.*\$138\.71/);
      }));

    void it("a buy whose remaining cost cannot be known: no figures, and the order is named", async () =>
      undone(async (tx) => {
        const id = await order(tx, { quantity: 100 });
        const c = await paperChangeReport(tx, { add: [], reduce: [] });
        assert.ok(c.status === "unavailable", JSON.stringify(c));
        assert.match(
          c.reason,
          new RegExp(`paper order ${String(id)} cannot be determined: it has no recorded reserve`),
        );
      }));

    void it("fills an ended order made that the ledger does not hold are said, not counted", async () =>
      undone(async (tx) => {
        // 50 at 0.78 and a fee of 1: 40, not the 23.12 that is half of the reserve
        const ended = { quantity: 100, reserve: "46.2375", filled: 50, state: "cancelled" };
        const id = await order(tx, { ...ended, fill: [0.78, 1] });
        const c = await report(tx);
        compare(c, [], [], { cash: START, note: "missing fills" });
        assert.match(
          c.notes[0],
          /^1 ended paper buy order\(s\) filled more than the ledger holds.*up to \$40\.00/,
        );
        // the cash compared above is the whole start: the note says the money is still in it
        assert.match(c.notes[0], /cash, available cash and equity still include the money/);
        // part of it in the ledger: the whole cost, never less than the missing part's
        const held = [await hold(tx, CID, 20, 0.78, A, id)];
        const part = await report(tx);
        compare(part, held, [], { cash: cashAfter(held), note: "part missing" });
        assert.match(part.notes[0], /up to \$40\.00/);
      }));

    void it("missing fills of an archived account: said, and that its cash is not counted", async () =>
      undone(async (tx) => {
        const ended = { quantity: 100, reserve: "46.2375", filled: 50, state: "cancelled" };
        await order(tx, { ...ended, fill: [0.78, 1] });
        await resetPaperAccount(tx, vault, A, {
          newId: "paper-fig-new",
          at: T - 1000,
          note: "test",
          capital: micro("4000"),
        });
        const c = await report(tx);
        compare(c, [], [], { cash: 4000, peak: 4000, note: "archived, missing fills" });
        assert.match(c.notes[0], /^1 ended paper buy.*neither is the money for them/);
        assert.doesNotMatch(c.notes[0], /still include/);
        // a buy still working there: said, and not in the cash locked
        await order(tx, { quantity: 100, reserve: "46.2375" });
        const more = await report(tx);
        compare(more, [], [], { cash: 4000, peak: 4000, note: "archived, working" });
        assert.match(more.notes[0], /\$46\.24 \(\$46\.24 of it in accounts a reset archived/);
      }));

    void it("missing fills with no recorded cost: said without a figure", async () =>
      undone(async (tx) => {
        const ended = { quantity: 100, reserve: "46.2375", filled: 50, state: "cancelled" };
        await order(tx, { ...ended, fill: [0.78, 1] });
        await order(tx, ended);
        const [said] = (await report(tx)).notes;
        assert.match(said, /^2 ended paper buy.*whose cost the recorded fills do not show/);
        assert.ok(!said.includes("$"), said);
      }));

    void it("two accounts at an intraday high: the response is one that could be reached, not one that is", async () =>
      undone(async (tx) => {
        await account(tx, "paper-fig-b");
        const held = [
          await hold(tx, CID, 2000, 0.05),
          await hold(tx, CID, 2000, 0.05, "paper-fig-b"),
          await hold(tx, "fig-g2-away", 2000, 0.05),
          await hold(tx, "fig-g2-away", 2000, 0.05, "paper-fig-b"),
        ];
        const c = await report(tx);
        const text = c.tradeoffs.find((t) => t.topic === "drawdown")?.text ?? "";
        // lost before the day ends: no daily record holds the high
        const paidAt = T + 2 * HOUR;
        await post(
          tx,
          held.map((h, k) =>
            ev({
              type: "settlement",
              contractId: h.contract,
              quantity: h.quantity,
              price: 0,
              amount: 0,
              accountId: h.account,
              venueTime: paidAt,
              venueRecordId: `high-${String(k)}`,
            }),
          ),
        );
        freeze(paidAt + 1000);
        const s = await riskStatusAt(tx, "paper", paidAt + 1000, paidAt + 1000);
        const shown = c.rows.find((r) => r.key === "drawdown_bad_week")?.current ?? 0;
        // the policy's record has no day that ended on the high: it says less, and has no response
        assert.ok(shown > 0.1 && s.drawdown.currentPct < 0.05, `${String(shown)} ${text}`);
        assert.equal(s.drawdown.level, null);
        assert.match(text, /That could reach the risk policy's response reduce_kelly/);
        assert.match(text, /the policy counts it only if the day ends on it/);
      }));

    void it("a void gives the money back and leaves nothing, and a part sold leaves the rest", async () =>
      undone(async (tx) => {
        const gone = await hold(tx, "fig-g3-home", 100, 0.4);
        const kept = await hold(tx, CID, 100, 0.4);
        await post(tx, [
          ev({
            type: "refund",
            contractId: "fig-g3-home",
            quantity: 100,
            amount: 40,
            accountId: A,
            venueTime: T - 1500,
            venueRecordId: "void",
          }),
          sell(CID, 50, 0.4, { accountId: A, venueTime: T - 1500, venueRecordId: "half" }),
        ]);
        const cash = START - gone.paid + 40 - kept.paid + 20;
        const held = [{ ...kept, quantity: 50, paid: kept.paid / 2 }];
        compare(await report(tx), held, [], { cash, note: "void" });
      }));

    void it("more than the bids would take: counted at zero, and said", async () =>
      undone(async (tx) => {
        const held = [await hold(tx, CID, 5000, 0.51)];
        const c = await report(tx);
        compare(c, held, [], { cash: cashAfter(held), note: "partly exitable" });
        assert.ok(
          c.notes.some((x) => /1 position\(s\) are only partly exitable now/.test(x)),
          JSON.stringify(c.notes),
        );
      }));

    void it("a replay account in the capital is said on the screen, with what it is worth", async () =>
      undone(async (tx) => {
        const held = [await hold(tx, CID, 100, 0.5)];
        assert.ok(!(await report(tx)).notes.some((x) => /^Capital here includes/.test(x)));
        await account(tx, "paper-fig-replay", 1_000_000, "replay");
        const c = await report(tx);
        compare(c, held, [], {
          cash: cashAfter(held, START + 1_000_000),
          peak: START + 1_000_000,
          note: "replay",
        });
        assert.ok(
          c.notes.some((x) => /1 replay account\(s\) worth \$1000000\.00 of/.test(x)),
          JSON.stringify(c.notes),
        );
      }));

    void it("an archived account gives no capital, and what it still holds is counted and said", async () =>
      undone(async (tx) => {
        const kept = await hold(tx, CID, 100, 0.5);
        await resetPaperAccount(tx, vault, A, {
          newId: "paper-fig-new",
          at: T - 1000,
          note: "test",
          capital: micro("4000"),
        });
        const c = await report(tx);
        const worth = 100 * (BID - feeAt(BID));
        assert.ok(Math.abs(c.ledger.equityUsd - 4000) < 1e-6, "the new account's money alone");
        const row = (key: string) => c.rows.find((r) => r.key === key)?.current;
        assert.deepEqual(
          [row("positions"), row("cost"), row("worst_case")],
          [1, round(kept.paid, 2), round(kept.paid, 2)],
        );
        assert.equal(row("worst_case_share"), round(kept.paid / 4000, 4));
        // that account's losses are measured on its own money: none here says how far they would fall
        assert.equal(row("drawdown_bad_week"), null);
        const fall = c.tradeoffs.find((t) => t.topic === "drawdown");
        assert.equal(fall?.direction, "not comparable");
        assert.doesNotMatch(fall.text, /%|response/);
        // it takes no orders, so a change that sells there is no change that can be made
        const sale = await paperChangeReport(tx, {
          add: [],
          reduce: [{ positionId: `${A}:${CID}`, contracts: 100 }],
        });
        assert.ok(sale.status === "unavailable");
        assert.match(sale.reason, /archived, which takes no orders/);
        const said = c.notes.filter((x) => /archived\. The figures count/.test(x));
        assert.equal(said.length, 1, JSON.stringify(c.notes));
        assert.ok(said[0].startsWith(`1 position(s) worth $${worth.toFixed(2)} now`), said[0]);
        assert.ok(!c.notes.some((x) => x.startsWith("Capital here includes")));
      }));

    void it("an archived position worth more than the new account does not take the section away", async () =>
      undone(async (tx) => {
        const kept = await hold(tx, CID, 2000, 0.05);
        await resetPaperAccount(tx, vault, A, {
          newId: "paper-fig-new",
          at: T - 1000,
          note: "test",
          capital: micro("500"),
        });
        const c = await report(tx);
        const row = (key: string) => c.rows.find((r) => r.key === key)?.current;
        assert.ok(2000 * (BID - feeAt(BID)) > 500);
        assert.equal(row("worst_case_share"), round(kept.paid / 500, 4));
      }));

    void it("settled and not paid yet: that is the reason, not a missing price", async () =>
      undone(async (tx) => {
        await hold(tx, CID, 100, 0.5);
        await status(tx, T - 500, "settled");
        await settle(tx, T - 400, "1");
        const c = await paperChangeReport(tx, { add: [], reduce: [] });
        assert.ok(c.status === "unavailable");
        assert.match(c.reason, /closed or settled and have not been paid/);
        assert.doesNotMatch(c.reason, /no current price/);
      }));

    for (const [name, quantity, price] of [
      ["bought far above today's price", 1000, 0.95],
      ["bought far below it", 2000, 0.05],
    ] as const)
      void it(`after the loss is really booked the policy's drawdown is the one shown: ${name}`, async () =>
        undone(async (tx) => {
          const held = [await hold(tx, CID, quantity, price)];
          const c = await report(tx);
          compare(c, held, [], { cash: cashAfter(held), note: name });
          const shown = c.rows.find((r) => r.key === "drawdown_bad_week")?.current;
          const sentence = c.tradeoffs.find((t) => t.topic === "drawdown")?.text ?? "";
          // the game is lost the next day, as games are
          const paidAt = T + 24 * HOUR;
          await post(tx, [
            ev({
              type: "settlement",
              contractId: CID,
              quantity,
              price: 0,
              amount: 0,
              accountId: A,
              venueTime: paidAt,
              venueRecordId: "lost",
            }),
          ]);
          freeze(paidAt + 1000);
          const s = await riskStatusAt(tx, "paper", paidAt + 1000, paidAt + 1000);
          assert.equal(shown, round(s.drawdown.currentPct, 4), name);
          // neither loss reaches a drawdown level: the sentence must not name a response
          assert.equal(s.drawdown.level, null);
          assert.match(sentence, /none of the risk policy's drawdown responses/);
        }));

    void it("a policy response in force is shown with its reason", async () =>
      undone(async (tx) => {
        await hold(tx, CID, 4000, 0.5);
        await post(tx, [
          ev({
            type: "settlement",
            contractId: CID,
            quantity: 4000,
            price: 0,
            amount: 0,
            accountId: A,
            venueTime: T - 1500,
            venueRecordId: "lost",
          }),
        ]);
        const c = await report(tx);
        const s = await riskStatusAt(tx, "paper", T, T);
        assert.ok(s.responses.length > 0);
        assert.deepEqual(
          c.responses,
          s.responses.map((r) => `${r.response}: ${r.because}`),
        );
      }));
  },
);
