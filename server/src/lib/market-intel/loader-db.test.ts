import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { completeness } from "../contract-spec/completeness.ts";
import { OWNER_SPEC_CONFIRMATIONS } from "../contract-spec/confirmations.ts";
import { extractPolymarketSpec } from "../contract-spec/polymarket-extract.ts";
import { acknowledgeSpecVersion, getSpec, saveSpecVersion } from "../contract-spec/store.ts";
import { estimateCostsAt } from "../costs/estimate-read.ts";
import { CONTRACTS, GAMES, KICK, setup } from "../venue-data/feed-fake.ts";
import type { VenueId } from "../venue-data/model.ts";
import { getMarket } from "../venue-data/read.ts";
import { mapContract } from "../venue-data/mapping.ts";
import { getExecutablePrice } from "../venue-data/read-executable.ts";
import { pgSink } from "../venue-data/store.ts";
import { saveMappings } from "../venue-data/store-mappings.ts";
import { APPROVED_WORDING_TEMPLATES } from "../venue-data/templates.ts";
import { gameVenueRows } from "./game-rows.ts";
import { STORED_READERS, storedComparisonLoader } from "./loader.ts";
import { runComparison, type ComparisonToolInput } from "./tool.ts";

/**
 * The loader over stored rows, against a real Postgres with every
 * migration: runs only when VENUE_TEST_DATABASE_URL is set. The recorded
 * Polymarket fixture is written through the feed and the Postgres sink; a
 * synthetic Kalshi contract sits in the same tables to prove it is not read.
 */
const url = process.env["VENUE_TEST_DATABASE_URL"];
const GAME = "2026_12_MIA_BUF";
const T0 = KICK - 3_600_000;
const NOW = T0 + 1_000;

void describe(
  "market-intel loader against Postgres",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const home = CONTRACTS.find((c) => c.marketKind === "moneyline" && c.outcomeLabel === "Bills");
    const homeId = home?.contractId ?? "";
    const mapped = CONTRACTS.map((c) => mapContract(c, GAMES, APPROVED_WORDING_TEMPLATES));
    const input: ComparisonToolInput = {
      gameId: GAME,
      outcome: "home",
      side: "buy",
      sizeContracts: 5,
    };
    const run = (now: number, over: Partial<ComparisonToolInput> = {}, venues = ["polymarket"]) =>
      runComparison(
        { ...input, ...over },
        { venues, inferenceDestination: null, load: storedComparisonLoader(db) },
        now,
      );
    const row = (o: Awaited<ReturnType<typeof run>>) => {
      const r = o.rows.find((x) => x.label === "executable");
      if (r?.label !== "executable") throw new Error("no row");
      return r;
    };

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(
        sql`TRUNCATE venue_contracts, venue_contract_status, venue_contract_mappings, venue_market_stats, venue_book_snapshots, venue_top_of_book, venue_trades, venue_feed_heartbeats, venue_feed_incidents, contract_spec_versions, contract_settlements`,
      );
      await db.execute(
        sql`DELETE FROM canonical_games WHERE home_team_key = 'nfl:BUF' AND away_team_key = 'nfl:MIA'`,
      );
      await db.insert(canonicalGames).values({
        gameId: GAME,
        season: 2026,
        week: 12,
        seasonType: "REG",
        homeTeamKey: "nfl:BUF",
        awayTeamKey: "nfl:MIA",
        kickoffAt: new Date(KICK),
        neutralSite: false,
      });
      const live = setup(T0, pgSink(db));
      await live.feed.discover({ from: KICK - 1, to: KICK + 1 });
      live.setBooks({ [homeId]: { bid: "0.40", ask: "0.42", hash: "a" } });
      await live.feed.refresh([homeId]);
      await live.feed.heartbeat();
      live.tick(600_000);
      live.setBooks({ [homeId]: { bid: "0.10", ask: "0.90", hash: "b" } });
      await live.feed.refresh([homeId]);
      await live.feed.heartbeat();
      await live.feed.flush();
      await saveMappings(db, "polymarket", mapped);
      for (const contract of CONTRACTS.filter((c) => c.marketKind === "moneyline")) {
        const m = mapped.find((x) => x.contractId === contract.contractId);
        const spec = extractPolymarketSpec({
          contract,
          canonicalGameId: m?.canonicalGameId ?? null,
          outcome: m?.outcome ?? null,
          clarifications: [],
          retrievedAt: T0,
          confirmations: OWNER_SPEC_CONFIRMATIONS,
        });
        const c = completeness(spec);
        await saveSpecVersion(db, "polymarket", {
          contractId: contract.contractId,
          version: 1,
          validFrom: T0,
          rawHash: spec.provenance.rawHash,
          spec,
          complete: c.complete,
          missing: c.missing,
          diff: null,
          reviewStatus: "initial",
        });
      }
      // A Kalshi contract on the same game and outcome, with a book nobody may read here.
      await db.execute(sql`INSERT INTO venue_contracts
        SELECT 'kalshi', 'KX-SYNTHETIC', event_id, 'KX-MARKET', title, market_kind, outcome_label, line, raw_wording, starts_at,
               home_name, home_alias, away_name, away_alias, tick_size, min_order_size, first_seen_at, updated_at, terms_effective_date, NULL
        FROM venue_contracts WHERE contract_id = ${homeId}`);
      await db.execute(sql`INSERT INTO venue_contract_mappings
        SELECT 'kalshi', 'KX-SYNTHETIC', status, canonical_game_id, outcome, flags, reasons, template_id, template, updated_at
        FROM venue_contract_mappings WHERE contract_id = ${homeId}`);
    });
    const homeSpec = async () => {
      const s = await getSpec(db, homeId, NOW);
      if (!s) throw new Error("no spec");
      return s;
    };
    /** Append versions 2 and up to the home contract, run, and take them away again. */
    const withVersions = async (
      versions: { validFrom: number; reviewStatus: "initial" | "changed_review" }[],
      then: () => Promise<void>,
    ) => {
      const v1 = await homeSpec();
      assert.equal(v1.version, 1);
      for (const [k, v] of versions.entries())
        await saveSpecVersion(db, "polymarket", { ...v1, ...v, version: k + 2 });
      try {
        await then();
      } finally {
        await db.execute(
          sql`DELETE FROM contract_spec_versions WHERE contract_id = ${homeId} AND version > 1`,
        );
      }
    };
    after(async () => {
      await db.execute(sql`DELETE FROM venue_contracts WHERE venue = 'kalshi'`);
      await db.execute(sql`DELETE FROM venue_contract_mappings WHERE venue = 'kalshi'`);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("loads the home contract from stored rows, with every term known", async () => {
      const l = await storedComparisonLoader(db)(input, ["polymarket", "kalshi"], NOW);
      assert.ok(l);
      assert.deepEqual(l.setAside, []);
      assert.deepEqual(
        l.contracts.map((c) => c.terms.spec.identity.contractId),
        [homeId],
      );
      const c = l.contracts[0];
      assert.ok(c);
      assert.deepEqual(
        [c.terms.league, c.terms.outcomes, c.terms.settlementCurrency, c.terms.startsAtMs],
        ["nfl", "two_way", "pUSD", home?.startsAt ?? null],
      );
      assert.equal(typeof c.terms.expiryMs, "number");
      assert.deepEqual([c.venueTs, c.receivedAt, c.feedStaleReasons], [T0, T0, []]);
      assert.equal(c.feeType, "sports_fees_v3");
    });
    void it("prices the size as get_executable_price does, with the fee estimate_costs gives", async () => {
      const o = await run(NOW);
      const r = row(o);
      assert.deepEqual([r.status, r.reasons, r.venue], ["ok", [], "polymarket"]);
      const exec = await getExecutablePrice(db, homeId, "buy", 5, NOW);
      assert.equal(r.quote?.averageFillPrice, exec?.result?.averagePrice);
      const costs = await estimateCostsAt(db, homeId, "yes", 5, NOW);
      assert.ok(costs.available);
      assert.equal(r.quote?.feesUsd, costs.components.find((c) => c.name === "fees")?.usd);
      // one venue: nothing to compare with
      assert.equal(o.comparison.best, null);
      assert.deepEqual(o.comparison.ranked, []);
      assert.doesNotMatch(JSON.stringify(o), /KX-|kalshi/i);
    });
    void it("no look-ahead: the later book is not seen before it arrived, and the older one is stale by then", async () => {
      const before = row(await run(T0 + 599_999));
      assert.deepEqual([before.status, before.quote], ["stale", null]);
      const after = row(await run(T0 + 600_000));
      assert.equal(after.quote?.averageFillPrice, 0.9);
      const early = await run(T0 - 1);
      assert.deepEqual([row(early).status, row(early).quote], ["missing", null]);
    });
    void it("a game's rows (B1): the stored price for display; for a model provider the cleared venue's alone", async () => {
      const load = storedComparisonLoader(db);
      const shown = (await gameVenueRows(GAME, null, load, NOW)).venues;
      const net = row(await run(NOW, { sizeContracts: 10 })).quote?.netPricePerContract;
      assert.ok(net);
      assert.deepEqual(
        shown.map((r) => [r.outcome, r.contractId === homeId, r.netPrice, r.freshness]),
        [
          ["home", true, net, "fresh"],
          ["away", false, "unavailable", "unavailable"],
        ],
      );
      const given = await gameVenueRows(GAME, "anthropic", load, NOW);
      assert.ok(JSON.stringify(given).includes(homeId), "Polymarket is cleared (D-204)");
      assert.doesNotMatch(JSON.stringify(given.venues), /kalshi/i);
      const none = JSON.stringify(await gameVenueRows(GAME, "unlisted-provider", load, NOW));
      for (const held of [homeId, String(net), "polymarket-intl", "0.42", "2026-"])
        assert.ok(!none.includes(held), held);
    });
    void it("the away contract was never priced: missing, no price", async () => {
      const r = row(await run(NOW, { outcome: "away" }));
      assert.deepEqual([r.status, r.quote], ["missing", null]);
    });
    void it("a game that is not on the schedule is not known", async () => {
      const r = row(await run(NOW, { gameId: "no_such_game" }));
      assert.deepEqual(r.reasons, ["game not known"]);
    });
    void it("get_market reads only the venues asked for, and every venue when none is named", async () => {
      const venues = async (only?: readonly VenueId[]) =>
        new Set((await getMarket(db, GAME, NOW, only)).contracts.map((c) => c.contract.venue));
      assert.deepEqual(await venues(["polymarket"]), new Set(["polymarket"]));
      assert.deepEqual(await venues(["kalshi"]), new Set(["kalshi"]));
      assert.deepEqual(await venues([]), new Set());
      assert.deepEqual(await venues(), new Set(["polymarket", "kalshi"]));
    });
    void it("a rules change nobody reviewed sets the contract aside, also after a later version that changed no text", async () => {
      await withVersions(
        [
          { validFrom: T0 + 100, reviewStatus: "changed_review" },
          { validFrom: T0 + 200, reviewStatus: "initial" },
        ],
        async () => {
          assert.equal((await homeSpec()).reviewStatus, "initial");
          for (const at of [T0 + 100, T0 + 200, NOW]) {
            const r = row(await run(at));
            assert.deepEqual([r.status, r.quote, r.receivedAt], ["ambiguous", null, null]);
            assert.match(r.reasons.join(), /rules changed and await/);
          }
          // not known yet before it was retrieved
          assert.equal(row(await run(T0 + 99)).status, "ok");
          await acknowledgeSpecVersion(db, homeId, 2);
          assert.equal(row(await run(NOW)).status, "ok");
        },
      );
    });
    void it("each change needs its own review: acknowledging the later one is not enough", async () => {
      await withVersions(
        [
          { validFrom: T0 + 100, reviewStatus: "changed_review" },
          { validFrom: T0 + 200, reviewStatus: "changed_review" },
        ],
        async () => {
          await acknowledgeSpecVersion(db, homeId, 3);
          assert.equal(row(await run(NOW)).status, "ambiguous");
          await acknowledgeSpecVersion(db, homeId, 2);
          assert.equal(row(await run(NOW)).status, "ok");
        },
      );
      // another venue's change on the same id is not this contract's
      await saveSpecVersion(db, "kalshi", {
        ...(await homeSpec()),
        version: 9,
        validFrom: T0 - 1,
        reviewStatus: "changed_review",
      });
      assert.equal(row(await run(NOW)).status, "ok");
      await db.execute(sql`DELETE FROM contract_spec_versions WHERE venue = 'kalshi'`);
    });
    void it("rows another venue stored under the same contract id are not taken for this one's", async () => {
      // its start is not read
      await db.execute(sql`INSERT INTO venue_contracts
        SELECT 'kalshi', contract_id, event_id, market_id, title, market_kind, outcome_label, line, raw_wording, starts_at + interval '1 day',
               home_name, home_alias, away_name, away_alias, tick_size, min_order_size, first_seen_at, updated_at, terms_effective_date, NULL
        FROM venue_contracts WHERE venue = 'polymarket' AND contract_id = ${homeId}`);
      const starts = await STORED_READERS.starts(db, "polymarket", [homeId]);
      assert.deepEqual([...starts], [[homeId, home?.startsAt ?? null]]);
      await db.execute(
        sql`DELETE FROM venue_contracts WHERE venue = 'kalshi' AND contract_id = ${homeId}`,
      );
      // its book is not priced
      await db.execute(
        sql`UPDATE venue_book_snapshots SET venue = 'kalshi' WHERE contract_id = ${homeId}`,
      );
      const r = row(await run(NOW));
      await db.execute(
        sql`UPDATE venue_book_snapshots SET venue = 'polymarket' WHERE contract_id = ${homeId}`,
      );
      assert.deepEqual(
        [r.status, r.quote, r.venueTs, r.receivedAt],
        ["ambiguous", null, null, null],
      );
      assert.match(r.reasons.join(), /another venue's/);
      assert.equal(row(await run(NOW)).status, "ok");
    });
    void it("a mapping back in review sets the contract aside", async () => {
      const m = mapped.filter((x) => x.contractId === homeId);
      await saveMappings(
        db,
        "polymarket",
        m.map((x) => ({ ...x, status: "review" as const })),
      );
      const r = row(await run(NOW));
      await saveMappings(db, "polymarket", m);
      assert.deepEqual([r.status, r.quote, r.contractId], ["ambiguous", null, homeId]);
      assert.equal(row(await run(NOW)).status, "ok");
    });
  },
);
