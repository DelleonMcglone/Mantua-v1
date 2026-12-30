/**
 * B4 on a real Postgres (only when VENUE_TEST_DATABASE_URL is set): the
 * finder over the stored schedule and contracts. The user sees what was
 * found; what the model may be told is the same whether anything was.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { CONTRACTS, GAMES, KICK, setup } from "../venue-data/feed-fake.ts";
import { mapContract } from "../venue-data/mapping.ts";
import { pgSink } from "../venue-data/store.ts";
import { saveMappings } from "../venue-data/store-mappings.ts";
import { APPROVED_WORDING_TEMPLATES } from "../venue-data/templates.ts";
import { modelView } from "../inference-gate/model-view.ts";
import { findContractTool, Handles } from "./find-contract.ts";
import { ownFieldsOf } from "./model-views.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const GAME = "2026_12_MIA_BUF";
const DAY = 86_400_000;

void describe(
  "the finder on stored data",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const wipe = async () => {
      await db.execute(
        sql`TRUNCATE venue_contracts, venue_contract_status, venue_contract_mappings, venue_market_stats, venue_book_snapshots, venue_top_of_book, venue_trades, venue_feed_heartbeats, venue_feed_incidents`,
      );
      await db.execute(sql`DELETE FROM canonical_games WHERE game_id = ${GAME}`);
    };
    const find = async (team: string, opponent: string | null = null, now = KICK - DAY) => {
      const handles = new Handles();
      const out = (await findContractTool(handles).run(
        { team, opponent },
        { db, now, accountId: "none" },
      )) as Record<string, unknown>;
      const told = modelView(
        "find_contract",
        "R1",
        "shown",
        ownFieldsOf("find_contract", out, now),
      );
      return {
        out,
        told,
        ids: handles.resolve({ gameId: out["game"], contractId: out["contract"] }),
      };
    };
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await wipe();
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
      const live = setup(KICK - 2 * DAY, pgSink(db));
      await live.feed.discover({ from: KICK - 1, to: KICK + 1 });
      await live.feed.flush();
      await saveMappings(
        db,
        "polymarket",
        CONTRACTS.map((c) => mapContract(c, GAMES, APPROVED_WORDING_TEMPLATES)),
      );
    });
    after(async () => {
      await wipe();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("each side's own win contract, before and during the game", async () => {
      const id = (label: string) =>
        CONTRACTS.find((c) => c.marketKind === "moneyline" && c.outcomeLabel === label)?.contractId;
      for (const [team, label] of [
        ["Bills", "Bills"],
        ["Miami", "Dolphins"],
      ] as const) {
        assert.ok(id(label));
        assert.deepEqual((await find(team)).ids, { gameId: GAME, contractId: id(label) }, team);
        assert.deepEqual((await find(team, null, KICK + 3_600_000)).ids, {
          gameId: GAME,
          contractId: id(label),
        });
      }
      assert.deepEqual((await find("Bills", "Dolphins")).ids, {
        gameId: GAME,
        contractId: id("Bills"),
      });
    });

    void it("the model is told the same words when nothing is found", async () => {
      const found = await find("Bills");
      assert.match(JSON.stringify(found.out), /nfl:BUF/, "the user sees the game");
      assert.doesNotMatch(found.told.content, /BUF|MIA|2026/);
      for (const [team, opponent, now] of [
        ["Bears", null, KICK - DAY],
        ["Bills", "Bears", KICK - DAY],
        ["Bills", "Bills", KICK - DAY],
        ["Bills", null, KICK - 20 * DAY],
        ["Bills", null, KICK + DAY],
      ] as const) {
        const none = await find(team, opponent, now);
        assert.match(JSON.stringify(none.out), /No game of this team/);
        assert.equal(none.told.content, found.told.content);
      }
    });
  },
);
