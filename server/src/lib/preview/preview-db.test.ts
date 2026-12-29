import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { consensusProbabilities } from "../../db/schema/odds-snapshots.ts";
import { OWNER_SPEC_CONFIRMATIONS } from "../contract-spec/confirmations.ts";
import { input } from "../contract-spec/extract-fake.ts";
import { extractPolymarketSpec } from "../contract-spec/polymarket-extract.ts";
import { saveSpecVersion } from "../contract-spec/store.ts";
import { portfolioStateAt } from "../ledger/state-read.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { venueReliability } from "../liquidity/reliability-read.ts";
import { createPaperAccount } from "../paper-trading/accounts.ts";
import { ordersOf } from "../paper-trading/orders-read.ts";
import { WIPE } from "../paper-trading/paper-db-fake.ts";
import { placeOrder } from "../paper-trading/place.ts";
import { confirmedPreview } from "../paper-trading/preview-fixture.ts";
import type { OrderRequest } from "../paper-trading/types.ts";
import { micro } from "../pnl/dec.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { venueAccuracy } from "../scenarios/read.ts";
import { forgetTopSeries, makerFillAt, priceRiskAt } from "../uncertainty/read.ts";
import { KICK, setup } from "../venue-data/feed-fake.ts";
import { pgSink } from "../venue-data/store.ts";
import { confirmPaperOrder, type Confirmation } from "./confirm.ts";
import { abandonPreview, createPreview, refreshPreview } from "./create.ts";
import { measureVenueOf } from "./measure-venue.ts";
import { at } from "./pick.ts";
import { preTradeFor } from "./sources-more.ts";
import { decisionsOf, getPreview } from "./store.ts";
import type { Preview } from "./types.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 31).toString("base64"));
const T0 = KICK - 3 * 3_600_000;
const NOW = T0 + 1000;
const restate = (p: Preview, over: Partial<Confirmation> = {}): Confirmation => ({
  ...p.confirm,
  ...over,
});

void describe(
  "trade previews on stored data (Task 028)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    let id = "";
    const make = (accountId = "paper-a", size: number | null = 10) =>
      createPreview(
        db,
        { contractId: id, side: "yes", accountId, kind: "limit", limitPrice: null, size },
        NOW,
      );
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(WIPE);
      await db.execute(sql`DELETE FROM canonical_games WHERE game_id = '2026_12_MIA_BUF'`);
      await db.execute(
        sql`DELETE FROM consensus_probabilities WHERE canonical_game_id = '2026_12_MIA_BUF'`,
      );
      await db.insert(schema.canonicalGames).values({
        gameId: "2026_12_MIA_BUF",
        season: 2026,
        week: 12,
        seasonType: "REG",
        homeTeamKey: "nfl:BUF",
        awayTeamKey: "nfl:MIA",
        kickoffAt: new Date(KICK),
        neutralSite: false,
      });
      await db.insert(consensusProbabilities).values({
        canonicalGameId: "2026_12_MIA_BUF",
        asOf: new Date(T0 - 60_000),
        kickoffAt: new Date(KICK),
        provider: "the-odds-api",
        aggregateMethod: "median",
        noVigMethod: "proportional",
        homeProb: "0.6",
        awayProb: "0.4",
        bookCount: 9,
        books: [],
      });
      const live = setup(T0, pgSink(db));
      await live.feed.discover({ from: KICK - 1, to: KICK + 1 });
      id = live.ids[0];
      live.setBooks({
        [live.ids[0]]: { bid: "0.40", ask: "0.42", hash: "a" },
        [live.ids[1]]: { bid: "0.55", ask: "0.58", hash: "b" },
      });
      await live.feed.refresh([live.ids[0], live.ids[1]]);
      await live.feed.heartbeat();
      await live.feed.flush();
      for (const [label, cid] of [
        ["Dolphins", live.ids[0]],
        ["Bills", live.ids[1]],
      ] as const)
        await saveSpecVersion(db, "polymarket", {
          contractId: cid,
          version: 1,
          validFrom: T0 - 120_000,
          rawHash: "h",
          spec: extractPolymarketSpec(
            input("moneyline", label, { confirmations: OWNER_SPEC_CONFIRMATIONS }),
          ),
          complete: true,
          missing: [],
          diff: null,
          reviewStatus: "initial",
        });
      await createPaperAccount(db, vault, {
        id: "paper-a",
        mode: "live_paper",
        strategy: "A",
        capital: micro("10000"),
        venue: "polymarket",
        at: T0 - 5000,
      });
      await createPaperAccount(db, vault, {
        id: "paper-poor",
        mode: "live_paper",
        strategy: "poor",
        capital: micro("1"),
        venue: "polymarket",
        at: T0 - 5000,
      });
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("create_preview: nine sections from the modules, frozen with its sources and recorded", async () => {
      const p = await make();
      assert.equal(p.sections.length, 9);
      assert.equal(p.live, false);
      assert.equal(p.call, "Pass");
      assert.match(
        p.callNotice ?? "",
        /^Mantua's call is Pass, not Actionable: no approved signal/,
      );
      assert.equal(p.input.limitPrice, 0.42); // the worst price for this size
      assert.equal(p.expiresAt, NOW + 60_000);
      const s = await getPreview(db, p.id);
      assert.ok(s && s.sources.ids.bookSnapshotId !== null && s.sources.ids.specVersion === 1);
      for (const n of p.sections.flatMap((x) => x.numbers))
        assert.equal(n.value, at(s.sources, n.source.path) ?? null, n.key);
      const deep = await make("paper-a", 20); // more than the book holds
      const w = deep.sections.flatMap((x) => x.warnings);
      assert.ok(
        w.includes("Partial fill: the book holds only 10 contracts at any price for this size."),
      );
      assert.ok(deep.blocked.includes("this size cannot be evaluated or does not fill"));
      await assert.rejects(
        db.execute(sql`UPDATE trade_previews SET call = 'Actionable' WHERE id = ${p.id}`),
      );
    });

    void it("the risk status reads the ledger once, however many days it covers", async () => {
      const seen: string[] = [];
      const logged: DB = drizzle({
        client: pool,
        schema,
        logger: { logQuery: (q) => void seen.push(q) },
      });
      const ledger = () => seen.filter((q) => q.includes('from "ledger_events"')).length;
      const DAY = 86_400_000;
      const first = await riskStatusAt(logged, "paper", NOW, NOW);
      const once = ledger();
      seen.length = 0;
      const later = await riskStatusAt(logged, "paper", NOW + 20 * DAY, NOW + 20 * DAY);
      assert.equal(ledger(), once, "the reads of the ledger grew with the days");
      assert.ok(later.drawdownHistory.days.length >= first.drawdownHistory.days.length + 20);
    });

    void it("a preview reads the risk status once, for its own checks and its pre-trade checks", async () => {
      const seen: string[] = [];
      const logged: DB = drizzle({
        client: pool,
        schema,
        logger: { logQuery: (q) => void seen.push(q) },
      });
      const ledger = () => seen.filter((q) => q.includes('from "ledger_events"')).length;
      await riskStatusAt(logged, "paper", NOW, NOW);
      const one = ledger();
      seen.length = 0;
      await portfolioStateAt(logged, "paper", NOW);
      const state = ledger();
      seen.length = 0;
      const p = await createPreview(
        logged,
        {
          contractId: id,
          side: "yes",
          accountId: "paper-a",
          kind: "limit",
          limitPrice: null,
          size: 10,
        },
        NOW,
      );
      assert.deepEqual(p.blocked, []);
      // the portfolio twice (the preview's and the exposure check's), the account's state, the risk once
      assert.ok(ledger() < 2 * one + 2 * state, `${String(ledger())} reads of the ledger`);
    });

    void it("a risk status that cannot be read still refuses the order", async () => {
      const input = { contractId: id, side: "yes", accountId: "paper-a", kind: "limit" } as const;
      const at = { ...input, limitPrice: 0.42, size: 10 };
      const failed = await preTradeFor(db, at, 10, 0.42, "polymarket", NOW, null);
      assert.ok(
        failed.reasons.some((r) => /risk/i.test(r)),
        failed.reasons.join("; "),
      );
      const read = await riskStatusAt(db, "paper", NOW, NOW);
      assert.deepEqual((await preTradeFor(db, at, 10, 0.42, "polymarket", NOW, read)).reasons, []);
    });

    void it("the venue's week is measured before a preview's moment, and serves the preview and its confirmation", async () => {
      const seen: string[] = [];
      const logged: DB = drizzle({
        client: pool,
        schema,
        logger: { logQuery: (q) => void seen.push(q) },
      });
      forgetTopSeries();
      const now = Date.now();
      await measureVenueOf(logged, id, now);
      assert.ok(seen.some((q) => q.includes('"venue_top_of_book"')));
      seen.length = 0;
      for (const at of [now + 30_000, now + 90_000]) {
        await priceRiskAt(logged, "polymarket", at);
        await makerFillAt(logged, "polymarket", at); // a limit below the market
        await venueReliability(logged, "polymarket", at);
        await venueAccuracy(logged, "polymarket", at);
      }
      assert.deepEqual(seen, []);
      await measureVenueOf(logged, "no-such-contract", now); // left for the preview to refuse
      assert.equal(seen.length, 1);
      forgetTopSeries();
    });

    void it("confirmation must restate the order, and a Pass needs its acknowledgement; then the paper order carries the preview", async () => {
      const p = await make();
      assert.equal(
        (await confirmPaperOrder(db, p.id, restate(p, { size: 21 }), NOW + 1000)).status,
        "refused",
      );
      const noAck = await confirmPaperOrder(db, p.id, restate(p), NOW + 1000);
      assert.deepEqual(noAck, {
        status: "refused",
        reasons: [
          "Mantua's call is Pass: acknowledge the Pass and its reasons to paper trade against it",
        ],
      });
      const ok = await confirmPaperOrder(
        db,
        p.id,
        restate(p, { acknowledgePass: true }),
        NOW + 1000,
      );
      assert.ok(ok.status === "placed" || ok.status === "rejected", JSON.stringify(ok));
      const d = await decisionsOf(db, p.id);
      assert.deepEqual(
        [d.length, d[0].decision, (d[0].acknowledgements as { pass?: boolean }).pass],
        [1, "confirmed", true],
      );
      const order = (await ordersOf(db, "live_paper")).find((o) => o.order.previewId === p.id);
      assert.equal(order?.order.links?.preview?.againstCall, true);
      assert.equal(
        (await confirmPaperOrder(db, p.id, restate(p, { acknowledgePass: true }), NOW + 2000))
          .status,
        "refused",
      );
    });

    void it("a placement that fails leaves the preview undecided: confirming again works", async () => {
      const p = await make("paper-a", 5);
      const c = restate(p, { acknowledgePass: true });
      await db.execute(
        sql`ALTER TABLE paper_sim_order_events RENAME TO paper_sim_order_events_away`,
      );
      try {
        await assert.rejects(confirmPaperOrder(db, p.id, c, NOW + 1000));
      } finally {
        await db.execute(
          sql`ALTER TABLE paper_sim_order_events_away RENAME TO paper_sim_order_events`,
        );
      }
      assert.deepEqual(await decisionsOf(db, p.id), []);
      const r = await confirmPaperOrder(db, p.id, c, NOW + 1500);
      assert.ok(r.status === "placed" || r.status === "rejected", JSON.stringify(r));
      assert.equal((await decisionsOf(db, p.id)).length, 1);
    });

    void it("a cost estimate that cannot be read does not stop the confirmation", async () => {
      const p = await make("paper-a", 5);
      let broken = 0;
      // the first fee read after the decision is the estimate's: make the database refuse it
      const breakEstimate = (client: pg.PoolClient) => {
        const real = client.query.bind(client) as (...a: unknown[]) => unknown;
        let decided = false;
        client.query = ((...a: unknown[]) => {
          const text = typeof a[0] === "string" ? a[0] : (a[0] as { text: string }).text;
          if (text.includes('insert into "trade_preview_decisions"')) decided = true;
          if (decided && broken === 0 && text.includes('"fee_schedule_versions"')) {
            broken += 1;
            return real("select 1/0");
          }
          return real(...a);
        }) as typeof client.query;
      };
      const own = new pg.Pool({ connectionString: url });
      own.on("connect", breakEstimate);
      try {
        const r = await confirmPaperOrder(
          drizzle({ client: own, schema }),
          p.id,
          restate(p, { acknowledgePass: true }),
          NOW + 1500,
        );
        assert.ok(r.status === "placed" || r.status === "rejected", JSON.stringify(r));
      } finally {
        await own.end();
      }
      assert.equal(broken, 1);
      assert.equal((await decisionsOf(db, p.id)).length, 1);
    });

    void it("an expired preview cannot be confirmed; refreshing it and editing the size are recorded with what changed", async () => {
      const p = await make();
      const late = await confirmPaperOrder(
        db,
        p.id,
        restate(p, { acknowledgePass: true }),
        NOW + 61_000,
      );
      assert.equal(late.status, "invalid");
      assert.ok(late.reasons.some((r) => r.startsWith("expired at")));
      const q = await refreshPreview(db, p.id, { size: 8 }, NOW + 62_000);
      assert.equal(q.refreshedFrom, p.id);
      assert.ok(q.changes.some((c) => c.key === "input.size" && c.before === 10 && c.after === 8));
      assert.deepEqual(
        (await decisionsOf(db, p.id)).map((x) => [x.decision, x.nextPreviewId]),
        [["edited", q.id]],
      );
      await abandonPreview(db, q.id, NOW + 63_000);
      assert.equal((await decisionsOf(db, q.id))[0]?.decision, "abandoned");
    });

    void it("a blocked preview records the block and places nothing", async () => {
      const p = await make("paper-poor");
      assert.ok(p.blocked.includes("not enough paper capital"));
      const r = await confirmPaperOrder(
        db,
        p.id,
        restate(p, { acknowledgePass: true }),
        NOW + 1000,
      );
      assert.equal(r.status, "blocked");
      assert.equal((await decisionsOf(db, p.id))[0]?.decision, "blocked");
      assert.equal(
        (await ordersOf(db, "live_paper")).some((o) => o.order.previewId === p.id),
        false,
      );
    });

    void it("a resting buy takes the room: the next preview is blocked for the same limit placement would refuse", async () => {
      const o: OrderRequest = {
        accountId: "paper-a",
        contractId: id,
        side: "buy",
        kind: "limit",
        quantity: micro("525"),
        limitPrice: micro("0.35"),
        tif: "GTC",
        expiresAt: null,
        links: null,
        previewId: null,
      };
      // 525 at 0.35 and the taker fee reserve 189.72 dollars of the 200.02 limit; the orders
      // confirmed above are still resting too, so there is no room for 10 more at 0.42
      const t = NOW + 70_000;
      const previewId = await confirmedPreview(db, o, t);
      const placed = await placeOrder(db, { ...o, previewId }, t, "live_paper");
      assert.deepEqual([placed.state, placed.reasons], ["accepted", []]);
      const p = await createPreview(
        db,
        {
          contractId: id,
          side: "yes",
          accountId: "paper-a",
          kind: "limit",
          limitPrice: null,
          size: 10,
        },
        t + 1000,
      );
      assert.ok(
        p.blocked.some((b) => b.startsWith("check_exposure: maximum per position")),
        JSON.stringify(p.blocked),
      );
    });
  },
);
