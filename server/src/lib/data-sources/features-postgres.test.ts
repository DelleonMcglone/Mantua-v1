import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../db/schema/index.ts";
import { eventContentHash } from "../sports/event-revisions.ts";
import { lineContentHash } from "../schedule/line-history.ts";

// Only this isolated test process supplies a fictitious approved source.
// No production registry entries are added or modified.
test(
  "synthetic history replays deterministically through the read-only SQL adapter",
  { skip: !process.env.FEATURE_FIXTURE_URL },
  async (t) => {
    t.mock.module("./feature-rights.ts", {
      namedExports: {
        featureSource: (provider: string) => {
          if (provider !== "fixture") throw new Error("refused");
          return "fixture";
        },
      },
    });
    const { materializeFeatures } = await import("./features.ts");
    const client = new pg.Client({ connectionString: process.env.FEATURE_FIXTURE_URL });
    await client.connect();
    try {
      await client.query(`set search_path=pg_temp;
    create temp table leagues(id int,slug text);
    create temp table events(id text,league_id int,provider text,provider_event_id text);
    create temp table event_revisions(id serial,event_id text,available_at timestamptz,provider text,status text,home_score int,away_score int,starts_at timestamptz,content_hash text,source_time timestamptz,observed_at timestamptz);
    create temp table event_line_history(id serial,provider text,provider_event_id text,league_slug text,book text,kind text,home_bps int,draw_bps int,away_bps int,starts_at timestamptz,content_hash text,read_at timestamptz,available_at timestamptz);
    insert into leagues values(1,'nba');
    insert into events values('id',1,'fixture','g')`);
      const db = drizzle(client, { schema });
      const startsAt = new Date("2030-01-02T00:00:00Z");
      const asOf = new Date("2030-01-01T00:00:00Z");
      const key = {
        provider: "fixture",
        leagueSlug: "nba",
        providerEventId: "g",
        kind: "current",
        book: "A",
        asOf,
      } as const;
      const eventHash = eventContentHash({
        eventId: "id",
        provider: "fixture",
        status: "scheduled",
        homeScore: null,
        awayScore: null,
        startsAt,
      });
      await client.query(
        "insert into event_revisions(event_id,provider,status,starts_at,content_hash,observed_at,available_at) values ('id','fixture','scheduled',$1,$2,$3,$3)",
        [startsAt, eventHash, asOf],
      );
      async function append(book: string, homeBps: number, available: Date, kickoff = startsAt) {
        const hash = lineContentHash({
          ...key,
          book,
          homeBps,
          awayBps: 10000 - homeBps,
          startsAt: kickoff,
        });
        await client.query(
          "insert into event_line_history(provider,provider_event_id,league_slug,book,kind,home_bps,away_bps,starts_at,content_hash,read_at,available_at) values ('fixture','g','nba',$1,'current',$2,$3,$4,$5,$6,$7)",
          [book, homeBps, 10000 - homeBps, kickoff, hash, asOf, available],
        );
      }
      await append("A", 5600, asOf);
      await append("B", 5000, asOf);
      const other = { ...key, book: "B" };
      const first = await materializeFeatures(db, [other, key], "evaluation");
      assert.deepEqual(first.rows[0].pricesBps, [5600, 4400]);
      assert.equal(first.rows[0].leadMs, 86400000);
      assert.match(first.datasetHash, /^[0-9a-f]{64}$/);
      const { sportReport } = await import("../benchmark/sport-report.ts");
      const { moneyline } = await import("../benchmark/sport-metrics.ts");
      const { level } = await import("../venue-data/units.ts");
      const bid = level("0.50", "5");
      const ask = level("0.54", "3");
      assert.ok(bid && ask);
      const at = asOf.getTime();
      const opts = {
        reportAt: startsAt.getTime() + 10000,
        maxLineAgeMs: 0,
        maxQuoteAgeMs: 1000,
        sizeContracts: 5,
      };
      const ruleHash = moneyline("nba").ruleHash;
      const evidence = {
        eventId: "id",
        asOf: asOf.toISOString(),
        result: {
          source: "fixture",
          providerEventId: "g",
          status: "final",
          homeScore: 105,
          awayScore: 104,
          finalDetail: "Final/OT",
          stale: false,
          availableAt: opts.reportAt,
          ruleHash,
        },
        forecast: {
          version: "fixture-v1",
          sources: ["fixture"],
          probabilities: [0.6, 0.4],
          availableAt: at,
        },
        quotes: [
          {
            source: "fixture",
            contractId: "home",
            eventId: "id",
            side: 0,
            venueTs: at - 5,
            receivedAt: at,
            ruleHash,
            book: { bids: [bid], asks: [ask] },
          },
        ],
        portfolio: {
          at,
          positions: [
            {
              gameId: "id",
              contractId: "home",
              accountId: "one",
              accountType: "paper",
              openedAt: at,
              pending: false,
              stale: false,
              contracts: 10,
              cost: 4,
              voidRefund: 0.4,
              ruleHash,
              side: 0,
            },
          ],
        },
      } as const;
      const report = sportReport(first, [evidence], opts);
      assert.equal(report.reports.length, 2);
      assert.equal(report.reports[0].coverage.scored, 1);
      assert.equal(report.reports[0].scores[0].bins[0].meanP, 0.56);
      assert.equal(report.reports[0].paired[0].sides[0].model.brier, (1 - 0.6) ** 2);
      assert.equal(report.reports[1].paired[0].sides[0].reference.brier, 0.25);
      assert.equal(report.reports[1].liquidity.partial, 1);
      assert.equal(report.exposure.length, 1);
      assert.equal(report.exposure[0].state, "covered");
      assert.equal(report.exposure[0].cost, 4);
      assert.equal(sportReport(first, [], opts).exposure[0].state, "incomplete");
      assert.throws(() => sportReport({ ...first, datasetHash: "bad" }, [], opts), /manifest/);
      assert.throws(
        () => sportReport({ ...first, purpose: "model_training" }, [], opts),
        /manifest/,
      );
      assert.throws(
        () =>
          sportReport(
            first,
            [{ ...evidence, forecast: { ...evidence.forecast, availableAt: at + 1 } }],
            opts,
          ),
        /future forecast/,
      );
      assert.throws(
        () =>
          sportReport(
            first,
            [{ ...evidence, result: { ...evidence.result, source: "blocked" } }],
            opts,
          ),
        /refused/,
      );
      assert.throws(
        () => sportReport(first, [{ ...evidence, portfolio: { at: at + 1, positions: [] } }], opts),
        /cutoff/,
      );
      await append("A", 5800, new Date(asOf.getTime() + 1));
      assert.deepEqual(await materializeFeatures(db, [key, other], "evaluation"), first);
      const later = await materializeFeatures(
        db,
        [{ ...key, asOf: new Date(asOf.getTime() + 1) }, other],
        "evaluation",
      );
      assert.equal(later.rows[0].line.id, 3);
      assert.equal(sportReport(later, [], opts).reports[0].coverage.stale, 1);
      assert.notEqual(later.datasetHash, first.datasetHash);
      await assert.rejects(materializeFeatures(db, [key, key], "evaluation"), /Duplicate/);
      await assert.rejects(
        materializeFeatures(db, [key, { ...other, provider: "blocked" }], "evaluation"),
        /refused/,
      );
      await assert.rejects(
        materializeFeatures(db, [{ ...key, book: "missing" }], "evaluation"),
        /Incomplete/,
      );
      await assert.rejects(
        materializeFeatures(db, [{ ...key, asOf: startsAt }], "evaluation"),
        /Ineligible/,
      );
      await append("C", 5100, asOf, new Date(startsAt.getTime() + 1000));
      await assert.rejects(
        materializeFeatures(db, [{ ...key, book: "C" }], "evaluation"),
        /Ineligible/,
      );
      // Same cutoff and reference book, distinct competition and outcome space.
      const soccerKey = { ...key, leagueSlug: "epl", providerEventId: "soccer" };
      const soccerHash = lineContentHash({
        ...soccerKey,
        startsAt,
        homeBps: 4000,
        awayBps: 3500,
        drawBps: 2500,
      });
      await client.query(
        "insert into leagues values(2,'epl'); insert into events values('soccer-id',2,'fixture','soccer')",
      );
      await client.query(
        "insert into event_revisions(event_id,provider,status,starts_at,content_hash,observed_at,available_at) values ('soccer-id','fixture','scheduled',$1,$2,$3,$3)",
        [startsAt, eventHash, asOf],
      );
      await client.query(
        "insert into event_line_history(provider,provider_event_id,league_slug,book,kind,home_bps,away_bps,draw_bps,starts_at,content_hash,read_at,available_at) values ('fixture','soccer','epl','A','current',4000,3500,2500,$1,$2,$3,$3)",
        [startsAt, soccerHash, asOf],
      );
      const mixed = await materializeFeatures(db, [soccerKey, key], "evaluation");
      const soccer = {
        eventId: "soccer-id",
        asOf: evidence.asOf,
        result: {
          ...evidence.result,
          providerEventId: "soccer",
          homeScore: 1,
          awayScore: 1,
          finalDetail: null,
          ruleHash: moneyline("epl").ruleHash,
        },
      };
      const comparison = sportReport(mixed, [evidence, soccer], opts);
      assert.equal(comparison.reports.length, 2);
      const epl = comparison.reports.find((r) => r.market.league === "epl");
      assert.ok(epl);
      assert.equal(epl.scores[2].side, "draw");
      assert.equal(epl.scores[2].brier, 0.5625);
      assert.equal(epl.paired.length, 0);
      assert.equal(epl.liquidity.meanSpread, null);
      assert.equal(comparison.exposure.length, 2);
      const held = sportReport(
        mixed,
        [evidence, { ...soccer, result: { ...soccer.result, finalDetail: "AET" } }],
        opts,
      );
      assert.equal(held.reports.find((r) => r.market.league === "epl")?.coverage.waiting, 1);
      await client.query("update event_line_history set home_bps=2500 where id=1");
      await assert.rejects(materializeFeatures(db, [key], "evaluation"), /hash mismatch/);
    } finally {
      await client.end();
    }
  },
);
