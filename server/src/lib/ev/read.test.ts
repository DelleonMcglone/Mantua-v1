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
import { KICK, setup } from "../venue-data/feed-fake.ts";
import { pgSink } from "../venue-data/store.ts";
import { estimateCostsAt } from "../costs/estimate-read.ts";
import { costModelFromDb } from "../costs/store.ts";
import { liquidityProfile } from "../liquidity/liquidity-profile.ts";
import { liquiditySlate } from "../liquidity/slate.ts";
import { BASE } from "../scenarios/engine.ts";
import { runScenarioAt, scenarioTableAt } from "../scenarios/read.ts";
import { loadScenario, saveScenario } from "../scenarios/saved.ts";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { readSettings } from "../sizing/settings.ts";
import { sizePosition, sizeSlateAt } from "../sizing/size-read.ts";
import { generateThesisAt, runTheses } from "../thesis/generate-read.ts";
import { generateThesis } from "../thesis/generate.ts";
import { latestThesis, moveTo, recordThesis, stateOf } from "../thesis/record.ts";
import { settleAndReview, storedReviews } from "../thesis/review-read.ts";
import { input as thesisInput } from "../thesis/thesis-fake.ts";
import { keyOf } from "../thesis/version.ts";
import { assessTrade } from "../trade-quality/assess-read.ts";
import { dueWaits, latestCall, recordCall, recordIfChanged } from "../trade-quality/record.ts";
import { replayCalls } from "../trade-quality/replay.ts";
import { payouts, recordedRows } from "../trade-quality/track-read.ts";
import { waitAlerts } from "../trade-quality/wait-alerts.ts";
import { runCalls } from "../trade-quality/waits.ts";
import { labelChanges } from "../uncertainty/label-change.ts";
import { expectedValue } from "./expected-value.ts";
import { testWipe } from "../test-wipe.ts";

/**
 * Integration test against a real Postgres with migrations 0039, 0040,
 * 0042 and 0043: runs only when VENUE_TEST_DATABASE_URL is set. Holds the
 * shared advisory lock so the other database tests never interleave.
 */
const url = process.env["VENUE_TEST_DATABASE_URL"];
const T0 = KICK - 3 * 3_600_000;

void describe(
  "expected_value against Postgres (Task 014)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    let ids: string[] = [];
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(
        sql`TRUNCATE venue_contracts, venue_contract_status, venue_contract_mappings, venue_book_snapshots, venue_top_of_book, venue_feed_heartbeats, contract_spec_versions`,
      );
      await db.execute(
        sql`DELETE FROM canonical_games WHERE home_team_key = 'nfl:BUF' AND away_team_key = 'nfl:MIA'`,
      );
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
      const cons = (asOf: number, home: string) => ({
        canonicalGameId: "2026_12_MIA_BUF",
        asOf: new Date(asOf),
        kickoffAt: new Date(KICK),
        provider: "the-odds-api",
        aggregateMethod: "median",
        noVigMethod: "proportional",
        homeProb: home,
        awayProb: String(1 - Number(home)),
        bookCount: 9,
        books: [],
      });
      await db
        .insert(consensusProbabilities)
        .values([cons(T0 - 60_000, "0.6"), cons(T0 + 60_000, "0.9")]);
      const live = setup(T0, pgSink(db));
      await live.feed.discover({ from: KICK - 1, to: KICK + 1 });
      ids = live.ids;
      live.setBooks({
        [ids[0]]: { bid: "0.40", ask: "0.42", hash: "a" },
        [ids[1]]: { bid: "0.55", ask: "0.58", hash: "b" },
      });
      await live.feed.refresh([ids[0], ids[1]]);
      await live.feed.heartbeat();
      await live.feed.flush();
      for (const [kind, label, id] of [
        ["moneyline", "Dolphins", ids[0]],
        ["moneyline", "Bills", ids[1]],
      ] as const) {
        const spec = extractPolymarketSpec(
          input(kind, label, { confirmations: OWNER_SPEC_CONFIRMATIONS }),
        );
        await saveSpecVersion(db, "polymarket", {
          contractId: id,
          version: 1,
          validFrom: T0 - 120_000,
          rawHash: "h",
          spec,
          complete: true,
          missing: [],
          diff: null,
          reviewStatus: "initial",
        });
      }
    });
    after(async () => {
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });
    void it("a research loader cannot override consensus when the eligibility file approves no models", async () => {
      const r = await expectedValue(db, ids[0], "yes", 1, T0 + 1000, null, () => {
        throw new Error("experimental loader called");
      });
      assert.ok(r?.evaluable);
      assert.equal(r.label, "no approved signal");
      assert.equal(r.sources.probability, "market consensus");
    });
    void it("YES on Dolphins at the stored ask, priced on the consensus as of then (0.6, not the later 0.9)", async () => {
      const r = await expectedValue(db, ids[0], "yes", 1, T0 + 1_000);
      assert.ok(r?.evaluable);
      assert.deepEqual(
        [r.payout.probability, r.price.averagePrice, r.ev.perContract, r.label],
        [0.4003, 0.42, -0.0197, "no approved signal"],
      );
    });
    void it("NO on Dolphins buys the Bills token at its own ask", async () => {
      const r = await expectedValue(db, ids[0], "no", 1, T0 + 1_000);
      assert.ok(r?.evaluable);
      assert.deepEqual([r.payout.probability, r.price.averagePrice], [0.5997, 0.58]);
    });
    void it("before the book existed, or once the feed stopped confirming: not evaluable", async () => {
      const early = await expectedValue(db, ids[0], "yes", 1, T0 - 1);
      const late = await expectedValue(db, ids[0], "yes", 1, T0 + 10 * 60_000);
      assert.equal(early?.evaluable ? null : early?.reason, "no order book at as_of");
      assert.equal(late?.evaluable ? null : late?.reason, "stale order book: feed_not_confirmed");
    });
    void it("the label-change report covers the slate and says why a contract was not evaluated", async () => {
      // the slate takes mapped contracts only; the fixture's mappings await review, and the report says so
      const queued = await labelChanges(db, T0 + 1_000, 1);
      assert.deepEqual([queued.contracts, queued.awaitingReview, queued.evaluated], [0, 2, 0]);
      await db.execute(sql`UPDATE venue_contract_mappings SET status = 'mapped'`);
      const fresh = await labelChanges(db, T0 + 1_000, 1);
      assert.ok(fresh.games >= 1);
      assert.deepEqual([fresh.contracts, fresh.evaluated, fresh.notEvaluable], [2, 2, []]);
      const stale = await labelChanges(db, T0 + 10 * 60_000, 1);
      assert.deepEqual(
        [stale.contracts, stale.evaluated, stale.notEvaluable],
        [2, 0, [{ reason: "stale order book: feed_not_confirmed", n: 2 }]],
      );
    });
    void it("estimate_costs and net EV from stored data: 1 contract at the 0.42 ask pays a 0.01218 fee", async () => {
      const c = await estimateCostsAt(db, ids[0], "yes", 1, T0 + 1_000);
      assert.ok(c.available);
      // 1 × 0.05 × 0.42 × 0.58 = 0.01218; mid (0.40 + 0.42) / 2 = 0.41 → spread 0.01
      assert.deepEqual(
        c.components.map((x) => [x.name, x.usd]),
        [
          ["spread", 0.01],
          ["impact", 0],
          ["fees", 0.01218],
          ["delay", 0],
          ["other", 0],
        ],
      );
      const r = await expectedValue(db, ids[0], "yes", 1, T0 + 1_000, await costModelFromDb(db));
      assert.ok(r?.evaluable && r.netEv);
      assert.equal(r.netEv.perContract, Math.round((r.ev.perContract - 0.01218) * 1e4) / 1e4);
      assert.equal(r.netEv.basis, "after fees and execution costs");
      const stale = await estimateCostsAt(db, ids[0], "yes", 1, T0 + 10 * 60_000);
      assert.deepEqual(stale, { available: false, reason: "stale order book: feed_not_confirmed" });
      const maker = await estimateCostsAt(db, ids[0], "yes", 1, T0 + 1_000, "maker");
      assert.ok(maker.available && maker.maker);
      assert.deepEqual(
        [maker.averagePrice, maker.components.find((x) => x.name === "fees")?.usd],
        [0.4, 0],
      );
    });
    void it("liquidity_profile and the liquidity slate from stored data, as of then", async () => {
      const p = await liquidityProfile(db, ids[0], T0 + 1_000);
      assert.ok(p?.profile && p.capacity);
      // one 10-contract ask level, 2¢ spread, nothing measured about its reliability
      assert.deepEqual(
        [p.label, p.profile.ask.totalContracts, p.profile.ask.concentration],
        ["thin", 10, 1],
      );
      assert.deepEqual(
        [p.capacity.displayedDepth, p.capacity.usableDepth, p.capacity.depthDiscount],
        [10, 5, "unmeasured depth counted at half"],
      );
      // the consensus prices the Dolphins at 0.4003 against a 0.42 ask: no size has positive net EV
      assert.deepEqual(
        [p.capacity.central, p.capacity.conservative, p.evLabel],
        [0, 0, "no approved signal"],
      );
      assert.deepEqual(
        [p.sources.specVersion, p.sources.costModel, p.sources.feeScheduleVersion],
        [1, "costs-016/1", 2],
      );
      assert.deepEqual([p.recent.tradeCount, p.reliability.fragileShare], [0, null]);
      // as_of filtering: once the feed has stopped confirming, the same contract is not tradeable
      const stale = await liquidityProfile(db, ids[0], T0 + 10 * 60_000);
      assert.deepEqual(
        [stale?.label, stale?.reasons, stale?.capacity],
        ["not tradeable", ["stale data: feed_not_confirmed"], null],
      );
      const slate = await liquiditySlate(db, T0 + 1_000);
      assert.equal(slate.contracts, 2);
      assert.deepEqual(
        slate.rows.map((r) => [r.label, r.conservativeCapacity, r.evLabel]),
        [
          ["thin", 5, "no approved signal"],
          ["thin", 0, "no approved signal"],
        ],
      );
    });
    void it("size_position and the sized slate from stored data: the consensus is never sized", async () => {
      const pf = paperPortfolio(10_000);
      // the committed settings (version 1) are in no-trades mode
      const byDefault = await sizePosition(db, ids[0], "yes", T0 + 1_000, pf);
      assert.ok(byDefault && byDefault.contracts === 0);
      assert.match(byDefault.reason ?? "", /^settings version 1 is set to no trades: /);
      // with sizing switched on, the zero comes from the label: no approved signal
      const on = [
        {
          ...readSettings().versions[0],
          version: 2,
          settings: { ...readSettings().versions[0].settings, mode: "sized" as const },
        },
      ];
      const sized = await sizePosition(db, ids[0], "yes", T0 + 1_000, pf, on);
      assert.deepEqual(
        [
          sized?.contracts,
          sized?.reason,
          sized?.sources["settingsVersion"],
          sized?.sources["specVersion"],
        ],
        [0, 'the EV label is "no approved signal": only "positive" is sized', 2, 1],
      );
      const slate = await sizeSlateAt(db, T0 + 1_000, pf, on);
      assert.deepEqual([slate?.sized, slate?.leftOut.length, slate?.settingsVersion], [[], 2, 2]);
      // before any settings version exists, nothing is sized
      const early = await sizePosition(db, ids[0], "yes", T0 + 1_000, pf, []);
      assert.equal(early?.reason, "no risk settings in force at as_of");
    });
    void it("scenarios from stored data: saved versions, run_scenario, the table, and nothing written to live stores", async () => {
      const counts = async () =>
        (
          await db.execute(
            sql`select (select count(*) from venue_book_snapshots)::int as books, (select count(*) from venue_top_of_book)::int as tops, (select count(*) from consensus_probabilities)::int as consensus, (select count(*) from contract_spec_versions)::int as specs, (select count(*) from fee_schedule_versions)::int as fees`,
          )
        ).rows[0];
      const before = await counts();
      await db.execute(sql`DELETE FROM saved_scenarios WHERE name = 'price-plus-4c'`);
      // saved, versioned: the same overrides again add nothing; changed overrides are version 2
      const v1 = await saveScenario(db, "price-plus-4c", { price_shift_cents: 4 });
      const again = await saveScenario(db, "price-plus-4c", { price_shift_cents: 4 });
      const v2 = await saveScenario(db, "price-plus-4c", {
        price_shift_cents: 4,
        depth_multiplier: 0.5,
      });
      assert.deepEqual([v1.version, again.version, v2.version], [1, 1, 2]);
      assert.deepEqual((await loadScenario(db, "price-plus-4c", 1))?.overrides, {
        price_shift_cents: 4,
      });
      assert.equal((await loadScenario(db, "price-plus-4c"))?.version, 2);
      await assert.rejects(saveScenario(db, "Bad Name", {}), /lower-case letters/);
      // run_scenario: the saved version on the stored book, 4¢ worse than the live result
      const pf = paperPortfolio(10_000);
      const on = [
        {
          ...readSettings().versions[0],
          version: 2,
          settings: { ...readSettings().versions[0].settings, mode: "sized" as const },
        },
      ];
      const [base] = await runScenarioAt(db, [ids[0]], BASE, T0 + 1_000, pf, on);
      const [moved] = await runScenarioAt(db, [ids[0]], v1, T0 + 1_000, pf, on);
      assert.ok(base.result && moved.result);
      const drop = (base.result.netEvPerContract ?? 0) - (moved.result.netEvPerContract ?? 0);
      assert.ok(drop > 0.039 && drop < 0.042, String(drop));
      assert.deepEqual(
        [
          moved.result.hypothetical,
          moved.result.scenario.id,
          moved.result.scenario.version,
          moved.result.baseAsOf,
        ],
        [true, "price-plus-4c", 1, T0 + 1_000],
      );
      // a status override has no model to translate it for the consensus, and says so
      const [refused] = await runScenarioAt(
        db,
        [ids[0]],
        { id: "hurts-out", version: 1, overrides: { qb_status: { "nfl:BUF": "out" } } },
        T0 + 1_000,
        pf,
        on,
      );
      assert.match(
        refused.errors.at(0) ?? "",
        /^qb_status: no information model translates a player's status/,
      );
      // the standard table: the consensus is not positive, so robustness does not apply
      const table = await scenarioTableAt(db, ids[0], T0 + 1_000, pf, on);
      assert.ok(table);
      assert.deepEqual(
        [table.robustness.label, table.base.label],
        ["not applicable", "no approved signal"],
      );
      assert.ok(
        table.rows.some((r) => r.id === "price-plus-3c") &&
          table.skipped.some((x) => x.id === "information"),
      );
      // hypothetical inputs never reach a live store
      assert.deepEqual(await counts(), before);
      await db.execute(sql`DELETE FROM saved_scenarios WHERE name = 'price-plus-4c'`);
    });
    void it("trade quality from stored data: the call, its record, immutability, and waits", async () => {
      await db.execute(testWipe(["trade_calls"]));
      // the consensus is not an approved signal: Pass, with every reason
      const now = T0 + 1_000;
      const got = await assessTrade(db, ids[0], "yes", now);
      assert.ok(got);
      const a = got.assessment;
      assert.deepEqual([a.call, a.rulesVersion, a.checklist.length], ["Pass", 1, 10]);
      assert.ok(a.reasons.some((r) => r.startsWith("no approved signal")) && a.reasons.length >= 2);
      assert.match(a.summary, /^Call: Pass \(rules version 1/);
      // recorded once; the same call again is not repeated
      const first = await recordIfChanged(db, a, got.facts);
      assert.ok(first !== null);
      assert.equal(await recordIfChanged(db, a, got.facts), null);
      assert.equal((await latestCall(db, ids[0], "yes"))?.assessment.call, "Pass");
      // a recorded call cannot be edited or deleted, and none is recorded at or after kickoff
      await assert.rejects(
        db.execute(sql`UPDATE trade_calls SET call = 'Actionable'`),
        /insert-only|Failed query/,
      );
      await assert.rejects(db.execute(sql`DELETE FROM trade_calls`), /insert-only|Failed query/);
      await assert.rejects(
        recordCall(db, { ...a, asOf: a.kickoffMs }, got.facts),
        /before kickoff/,
      );
      await assert.rejects(
        db.execute(
          sql`INSERT INTO trade_calls (contract_id, side, game_id, as_of, kickoff_at, kind, call, rules_version, facts, assessment)
              VALUES ('x', 'yes', 'g', now(), now(), 'call', 'Pass', 1, '{}', '{}')`,
        ),
        /trade_calls_before_kickoff|Failed query/,
      );
      // a wait whose trigger has come is re-assessed and linked; one whose kickoff has come expires
      const waiting = {
        ...a,
        call: "Wait" as const,
        wait: { trigger: "inactives", at: now + 60_000, actionableIf: "x", passIf: "y" },
      };
      const waitId = await recordCall(db, waiting, got.facts, "call", first);
      const late = { ...waiting, contractId: ids[1], kickoffMs: now + 90_000 };
      const lateId = await recordCall(db, late, got.facts);
      assert.deepEqual((await dueWaits(db, now)).length, 0);
      const run = await runCalls(db, now + 120_000);
      assert.deepEqual(
        run.waitsResolved.map((w) => [w.from, w.to]).sort(),
        [
          [lateId, "expired at kickoff"],
          [waitId, "Pass"],
        ].sort(),
      );
      const re = await latestCall(db, ids[0], "yes");
      assert.deepEqual(
        [re?.kind, re?.previousId, re?.assessment.call],
        ["reassessment", waitId, "Pass"],
      );
      assert.equal(
        (await latestCall(db, ids[1], "yes"))?.kind === "expiry" ||
          (await latestCall(db, ids[1], "yes"))?.kind === "call",
        true,
      );
      assert.equal((await waitAlerts(db, Date.now())).at(0)?.id, "trade-wait-resolved");
      // a slate with no actionable opportunity is a normal result, shown plainly
      assert.equal(run.calls.Actionable, 0);
      assert.equal(
        run.slate.note,
        "No actionable opportunity on this slate. That is a normal result.",
      );
      // information arriving early: a wait whose call changes before its trigger is a reassessment
      // linked to the wait (so it alerts and counts in the track record); a wait that stays a wait is not
      const far = { ...waiting, wait: { ...waiting.wait, at: now + 3_600_000 } };
      const earlyWait = await recordIfChanged(db, far, got.facts);
      assert.equal((await latestCall(db, ids[0], "yes"))?.kind, "call");
      const moved = { ...far, wait: { ...far.wait, at: now + 1_800_000 } };
      const movedWait = await recordIfChanged(db, moved, got.facts);
      assert.deepEqual(
        [
          (await latestCall(db, ids[0], "yes"))?.kind,
          (await latestCall(db, ids[0], "yes"))?.previousId,
        ],
        ["call", earlyWait],
      );
      assert.equal((await dueWaits(db, now)).length, 0);
      const resolvedEarly = await recordIfChanged(db, a, got.facts);
      const early = await latestCall(db, ids[0], "yes");
      assert.deepEqual(
        [early?.id, early?.kind, early?.previousId, early?.assessment.call],
        [resolvedEarly, "reassessment", movedWait, "Pass"],
      );
      assert.equal(await recordIfChanged(db, a, got.facts), null);
      // the track record's readers: the recorded rows carry the prediction and the price of their facts
      const stored = await recordedRows(db);
      assert.ok(stored.length >= 4 && stored.every((r) => r.contractId.length > 0));
      assert.ok((await payouts(db)) instanceof Map);
      assert.ok(Array.isArray(await replayCalls(db, now, await costModelFromDb(db))));
      await db.execute(testWipe(["trade_calls"]));
    });
    void it("theses from stored data: none for a Pass; versions, lifecycle, immutability, settlement and review", async () => {
      await db.execute(testWipe(["theses", "thesis_events"]));
      await db.execute(sql`DELETE FROM contract_settlements WHERE contract_id = ${ids[0]}`);
      const now = T0 + 1_000;
      // the consensus is not an approved signal: the call is Pass, and a Pass has no thesis
      const g = await generateThesisAt(db, ids[0], "yes", now);
      assert.ok(g && !g.generated.ok);
      assert.equal(g.generated.reason, "a Pass has no thesis");
      assert.ok(g.input.detail.label.length > 0 && g.input.detail.scenarios.length > 0);
      const run = await runTheses(db, now);
      assert.deepEqual(
        [run.theses.length, run.recorded.length, (run.calls["Pass"] ?? 0) > 0],
        [0, 0, true],
      );
      // a constructed thesis on the stored contract: recorded once, a new linked version when a key input changes
      const on = { contractId: ids[0], asOf: now, kickoffMs: KICK };
      const i1 = thesisInput(on);
      const i2 = thesisInput({ ...on, price: { average: 0.53, effective: 0.54 } });
      const [t1, t2] = [generateThesis(i1), generateThesis(i2)];
      assert.ok(t1.ok && t2.ok);
      const first = await recordThesis(db, t1.thesis, keyOf(i1));
      assert.deepEqual([first?.version, first?.changes], [1, []]);
      assert.equal(await recordThesis(db, t1.thesis, keyOf(i1)), null);
      assert.equal((await stateOf(db, ids[0], "yes"))?.state, "draft");
      const second = await recordThesis(db, t2.thesis, keyOf(i2));
      assert.deepEqual(
        [second?.version, second?.changes],
        [2, [{ field: "priceCents", from: 50, to: 53 }]],
      );
      assert.equal((await latestThesis(db, ids[0], "yes"))?.version, 2);
      // nothing recorded is edited or deleted, and no version is recorded at or after kickoff
      await assert.rejects(
        db.execute(sql`UPDATE theses SET call = 'Pass'`),
        /insert-only|Failed query/,
      );
      await assert.rejects(db.execute(sql`DELETE FROM thesis_events`), /insert-only|Failed query/);
      await assert.rejects(
        recordThesis(db, { ...t2.thesis, asOf: KICK }, keyOf(i2)),
        /before kickoff/,
      );
      // lifecycle: an illegal move is refused; the slate's Pass invalidates the open thesis; a new version re-opens it
      await assert.rejects(
        moveTo(db, ids[0], "yes", "reviewed", now),
        /cannot move from draft to reviewed/,
      );
      assert.deepEqual((await runTheses(db, now + 1_000)).invalidated.includes(ids[0]), true);
      assert.equal((await stateOf(db, ids[0], "yes"))?.state, "invalidated");
      const third = await recordThesis(db, t2.thesis, keyOf(i2));
      assert.deepEqual([third?.version, (await stateOf(db, ids[0], "yes"))?.state], [3, "draft"]);
      await moveTo(db, ids[0], "yes", "active", now + 2_000, {
        source: "paper",
        contracts: 100,
        price: 0.512,
      });
      // settlement: the thesis is settled, reviewed, and the review stored
      assert.deepEqual(await settleAndReview(db, KICK + 5 * 3_600_000), []);
      await db.insert(schema.contractSettlements).values({
        venue: "polymarket",
        contractId: ids[0],
        canonicalGameId: "2026_12_MIA_BUF",
        settledAt: new Date(KICK + 4 * 3_600_000),
        observedAt: new Date(KICK + 4 * 3_600_000),
        actualPayout: "1",
        predictedPayout: "1",
        predictedReason: "test",
        delayHours: "1",
        judgedForTime: true,
        flags: [],
        statuses: [],
      });
      const reviews = await settleAndReview(db, KICK + 5 * 3_600_000);
      const r = reviews.at(0);
      // 100 × (1 − 0.512) = 48.8; no post-game factor data is stored, so the factors are unverifiable
      assert.deepEqual(
        [
          reviews.length,
          r?.outcome,
          r?.pnlUsd,
          r?.label,
          r?.disagreement,
          r?.invalidated?.length !== undefined,
        ],
        [1, "won", 48.8, "unverifiable", "valuation difference", true],
      );
      assert.deepEqual(
        r?.factors.map((f) => f.factor),
        ["quarterback", "team strength", "home field", "rest"],
      );
      assert.equal((await stateOf(db, ids[0], "yes"))?.state, "reviewed");
      const stored = await storedReviews(db);
      assert.deepEqual([stored.aggregate.reviews, stored.aggregate.labels.unverifiable], [1, 1]);
      assert.deepEqual(await settleAndReview(db, KICK + 6 * 3_600_000), []);
      await db.execute(sql`DELETE FROM contract_settlements WHERE contract_id = ${ids[0]}`);
      await db.execute(testWipe(["theses", "thesis_events"]));
    });
  },
);
