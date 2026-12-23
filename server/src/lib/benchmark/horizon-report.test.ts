import { specialistPanel, specialistPreflight } from "./specialist-panel.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { LEAGUE_REGISTRY } from "../schedule/registry.ts";
import { level } from "../venue-data/units.ts";
import { preflight } from "../experiments/prospective-plan.ts";
import { moneyline } from "./sport-metrics.ts";
import { horizonReport, type Scheduled, type Observation } from "./horizon-report.ts";

const end = Date.UTC(2035, 0, 1);
const window = {
  registeredAt: Date.UTC(2028, 0, 1),
  startsAt: Date.UTC(2029, 0, 1),
  endsAt: end,
  reportAt: end,
};
function fixture(league = "nfl", i = 0, horizon = 1) {
  const { ruleHash, sides } = moneyline(league);
  const side = sides.length === 3 ? 2 : 0;
  const eventId = String(i),
    kickoff = Date.UTC(2030, 0, 1) + i * 604800000;
  const at = kickoff - horizon * 3600000;
  const game: Scheduled = {
    eventId,
    league,
    kickoff,
    result: {
      status: "final",
      homeScore: 2,
      awayScore: side === 2 ? 2 : i % 2,
      source: "fixture",
      providerEventId: eventId,
      finalDetail: null,
      ruleHash,
      availableAt: kickoff + 100,
      stale: false,
    },
  };
  const ask = level("0.50", "6");
  assert.ok(ask);
  const row: Observation = {
    league,
    eventId,
    side,
    horizon,
    ruleHash,
    candidate: { source: "v1", p: 0.8, observedAt: at, receivedAt: at },
    consensus: { source: "reference", p: 0.4, observedAt: at, receivedAt: at },
    close: { source: "reference", p: 0.45, observedAt: kickoff - 2, receivedAt: kickoff - 1 },
    quote: {
      source: "fixture",
      contractId: "contract-" + eventId,
      eventId,
      side,
      ruleHash,
      venueTs: at - 1,
      receivedAt: at,
      feeKnownAt: at,
      feePerContract: 0.02,
      book: { bids: [], asks: [ask] },
    },
  };
  return { row, game, at };
}

test("draft fingerprint and rights fail closed before registration", () => {
  const r = preflight();
  assert.equal(r.sha256, "9a905cf2545f9d3fa17e4c295b68bf73cca455d1cb9e686e1b22a32e85617a6b");
  assert.equal(r.collectionAllowed, false);
  assert.equal(r.promotionAllowed, false);
  assert.equal(r.permissions.length, 3);
  assert.deepEqual(
    r.permissions.map((p) => [p.source, p.evaluation]),
    [
      ["sportradar-nfl", "unverified"],
      ["the-odds-api", "authorized"],
      ["kalshi", "prohibited"],
    ],
  );
});

for (const league of LEAGUE_REGISTRY) {
  test(league.leagueId + " keeps contract and horizon denominators with paired scores", () => {
    const { game, row } = fixture(league.leagueId);
    const second = fixture(league.leagueId, 1, 24);
    const cells = horizonReport([game, second.game], [row, second.row], window);
    assert.equal(cells.length, moneyline(league.leagueId).sides.length * 2);
    const scored = cells.filter((c) => c.scored);
    assert.equal(scored.length, 2);
    for (const cell of scored) {
      assert.equal(cell.side, row.side === 2 ? "draw" : "home");
      assert.equal(cell.coverage, 0.5);
      assert.equal(cell.jointCount, 1);
      assert.equal(cell.market.brier, 0.36);
      assert.ok(Math.abs((cell.blend.brier ?? 0) - 0.16) < 1e-9);
      assert.ok(Math.abs((cell.blend.ece ?? 0) - 0.4) < 1e-9);
      assert.ok((cell.logLossGain ?? 0) > 0);
      assert.ok(Math.abs((cell.clvBps ?? 0) - 500) < 1e-8);
      assert.equal(cell.intervals.blend.brier, null);
      const quote = cell.audit.find((a) => a.execution.state === "priced")?.execution;
      assert.ok(quote?.state === "priced");
      assert.equal(quote.allIn, 0.52);
      assert.equal(quote.displayed, 6);
    }
  });
}

test("future, stale and mismatched observations never become valid measurements", () => {
  const { game, row, at } = fixture();
  const { candidate, quote, close } = row;
  assert.ok(candidate && quote && close && game.result);
  const run = (over: Partial<Observation>, g = game) =>
    horizonReport([g], [{ ...row, ...over }], window).find(
      (c) => c.horizon === 1 && c.side === "home",
    );
  assert.equal(run({ candidate: { ...candidate, receivedAt: at + 1 } })?.scored, 0);
  assert.equal(run({ candidate: { ...candidate, observedAt: at - 300001 } })?.scored, 0);
  assert.equal(run({ candidate: { ...candidate, p: NaN } })?.scored, 0);
  assert.equal(run({}, { ...game, result: { ...game.result, availableAt: end + 1 } })?.scored, 0);
  assert.equal(run({ close: { ...close, source: "other" } })?.clvBps, null);
  assert.equal(run({ close: { ...close, receivedAt: game.kickoff } })?.clvCount, 0);
  for (const q of [
    { ...quote, feeKnownAt: at + 1 },
    { ...quote, feePerContract: null },
    { ...quote, eventId: "other" },
    { ...quote, venueTs: at - 300001 },
    { ...quote, book: { bids: [], asks: [] } },
  ]) {
    const cell = run({ quote: q });
    assert.equal(cell?.priced, 0);
    assert.equal(cell.scored, 1);
    assert.equal(cell.jointCount, 0);
  }
  assert.throws(() => run({ ruleHash: "wrong" }), /Unmatched/);
  assert.throws(() => horizonReport([game], [row, row], window), /duplicate/);
  assert.throws(() => horizonReport([game, game], [], window), /Duplicate/);
});

test("weekly intervals are reproducible under input reversal with sparse closes", () => {
  const data = Array.from({ length: 30 }, (_, i) => fixture("nba", i));
  const games = data.map((d) => d.game);
  const rows = data.map(({ row }, i) => ({ ...row, close: i ? row.close : null }));
  const run = () => horizonReport(games, rows, window).find((c) => c.scored);
  const r = run();
  assert.ok(r?.intervals.market.logLoss);
  assert.equal(r.intervals.weeks, 30);
  assert.ok(r.intervals.specialistGain);
  assert.ok(r.intervals.blendVsSpecialist);
  assert.equal(r.intervals.clvBps, null);
  games.reverse();
  rows.reverse();
  assert.deepEqual(run(), r);
});

test("signed CLV reverses on a lower forecast and vanishes on a tie", () => {
  const { game, row } = fixture();
  const candidate = row.candidate;
  assert.ok(candidate);
  const run = (p: number) =>
    horizonReport([game], [{ ...row, candidate: { ...candidate, p } }], window).find(
      (c) => c.scored,
    );
  assert.ok(Math.abs((run(0.2)?.clvBps ?? 0) + 500) < 1e-9);
  assert.equal(run(0.4)?.clvBps, null);
  assert.equal(run(0.4)?.jointCount, 0);
  assert.equal(run(0.2)?.jointCount, 1);
});

test("a missing slate remains visible and versions cannot be pooled", () => {
  const { game, row } = fixture();
  const other = fixture("nfl", 1);
  const games = [game, other.game];
  const cells = horizonReport(games, [], window);
  assert.equal(cells.length, 4);
  assert.ok(cells.every((c) => c.expected === 2 && c.coverage === 0 && c.logLossGain === null));
  const candidate = other.row.candidate;
  assert.ok(candidate);
  assert.throws(
    () =>
      horizonReport(
        games,
        [row, { ...other.row, candidate: { ...candidate, source: "v2" } }],
        window,
      ),
    /Mixed/,
  );
});

test("all specialists, blends and consensus share the exact decision and paired sample", () => {
  const data = Array.from({ length: 4 }, (_, i) => fixture("nfl", i));
  const rows = data.map(({ row }, i) => {
    const { candidate, ...shared } = row;
    assert.ok(candidate);
    const second = {
      ...candidate,
      source: "v2",
      p: 0.2,
      observedAt: candidate.observedAt - (i === 1 ? 1 : 0),
      receivedAt: candidate.receivedAt + (i === 2 ? 1 : 0),
    };
    return { ...shared, forecasts: i === 3 ? [candidate] : [second, candidate] };
  });
  const games = data.map((d) => d.game);
  const panel = specialistPanel(games, rows, ["v1", "v2"], window);
  const [a, b] = panel.map((p) => p.cells.find((c) => c.scored));
  assert.ok(a && b);
  assert.equal(a.expected, 4);
  assert.equal(a.scored, 1);
  assert.deepEqual(a.market, b.market);
  assert.deepEqual(
    a.audit.map((r) => r.status),
    b.audit.map((r) => r.status),
  );
  assert.ok((a.specialistGain ?? 0) > 0 && (b.specialistGain ?? 0) < 0);
  assert.ok((a.blendVsSpecialist ?? 0) < 0 && (b.blendVsSpecialist ?? 0) > 0);
  assert.throws(() => specialistPanel(games, rows, ["v1"], window), /unknown/);
  assert.throws(() => specialistPanel(games, rows, ["v1", "v1"], window), /Invalid/);
});
test("spent, sealed and unregistered cohorts cannot authorize a specialist comparison", () => {
  for (const status of ["spent", "sealed"] as const) {
    const check = specialistPreflight("old", [{ id: "old", status }]);
    assert.equal(check.allowed, false);
    assert.ok(check.blockers.includes(status + " holdout excluded"));
  }
  assert.equal(specialistPreflight("new", []).allowed, false);
});

test("D-195 resumes research without granting data, trading or promotion permissions", () => {
  const r = preflight();
  assert.equal(r.researchAuthorization, "D-195");
  assert.equal(r.researchResumed, true);
  assert.equal(r.inventory.registered, 42);
  assert.equal(r.inventory.evaluationAuthorized, 1);
  assert.deepEqual(r.inventory.eligible, ["the-odds-api"]);
  assert.deepEqual(
    r.permissions.map((p) => p.ready),
    [false, true, false],
  );
  assert.equal(r.liveTradingAllowed, false);
  assert.equal(r.promotionAllowed, false);
  assert.equal(r.collectionAllowed, false);
  const s = specialistPreflight("prospective", []);
  assert.equal(s.allowed, false);
  assert.equal(s.liveTradingAllowed, false);
  assert.equal(s.promotionAllowed, false);
  assert.equal(s.family.adjustment, "Holm");
  assert.equal(s.family.missingP, 1);
  assert.equal(new Set(s.family.hypotheses.map((h) => JSON.stringify(h))).size, 20);
});

test("rejects retrospective registration, unfinished windows and pre-window decisions", () => {
  const { game, row, at } = fixture("nfl", 0, 24);
  for (const invalid of [
    { registeredAt: window.startsAt },
    { reportAt: end - 1 },
    { startsAt: at + 1 },
    { endsAt: game.kickoff },
    { startsAt: NaN },
  ]) {
    assert.throws(() => horizonReport([game], [row], { ...window, ...invalid }), /window/);
  }
});

test("a pre-window book, forecast or result gets no credit even inside the age tolerance", () => {
  const { game, row, at } = fixture("nfl", 0, 24);
  assert.ok(row.candidate && game.result);
  const w = { ...window, startsAt: at };
  const cell = horizonReport([game], [row], w).find((c) => c.horizon === 24 && c.side === "home");
  assert.equal(cell?.scored, 1);
  assert.equal(cell.priced, 0);
  const early = { ...row, candidate: { ...row.candidate, observedAt: at - 1 } };
  const missing = horizonReport([game], [early], w).find(
    (c) => c.horizon === 24 && c.side === "home",
  );
  assert.equal(missing?.expected, 1);
  assert.equal(missing.scored, 0);
  const late = { ...game, result: { ...game.result, availableAt: end } };
  assert.ok(horizonReport([late], [row], w).every((c) => c.scored === 0));
});

test("original Odds API receipt controls score and CLV expiry after replay", () => {
  const { game, row, at } = fixture();
  assert.ok(row.consensus && row.close);
  const firstReceipt = at - 100;
  const expires = firstReceipt + 2282 * 86400000;
  const consensus = { ...row.consensus, source: "the-odds-api", firstReceipt };
  const close = { ...row.close, source: "the-odds-api", firstReceipt: game.kickoff - 1 };
  const run = (reportAt: number, over: Partial<Observation> = {}) =>
    horizonReport([game], [{ ...row, consensus, close, ...over }], { ...window, reportAt }).find(
      (c) => c.horizon === 1 && c.side === "home",
    );
  assert.equal(run(expires - 1)?.clvCount, 1);
  assert.equal(run(expires)?.scored, 0);
  assert.equal(run(expires)?.expected, 1);
  assert.equal(run(end, { consensus: { ...row.consensus, source: "the-odds-api" } })?.scored, 0);
  assert.equal(run(end, { consensus: { ...consensus, firstReceipt: at + 1 } })?.scored, 0);
  assert.equal(run(end, { close: { ...close, earlierDeadline: end } })?.clvCount, 0);
  assert.equal(run(end, { close: { ...close, earlierDeadline: end } })?.scored, 1);
});

test("trial identities cannot enter paired benchmarks, quote checks or specialist panels", () => {
  const { row, game } = fixture();
  assert.ok(row.quote && row.consensus && row.candidate && row.close && game.result);
  const result = game.result;
  const source = "sr-trial-nfl";
  for (const over of [
    { quote: { ...row.quote, source } },
    { consensus: { ...row.consensus, source } },
    { candidate: { ...row.candidate, source } },
    { close: { ...row.close, source } },
  ]) {
    assert.throws(() => horizonReport([game], [{ ...row, ...over }], window), /Trial product/);
  }
  assert.throws(
    () => horizonReport([{ ...game, result: { ...result, source } }], [row], window),
    /Trial product/,
  );
  assert.throws(() => specialistPanel([game], [], [source], window), /Trial product/);
  assert.equal(preflight().developmentTrials.eligibleForScoring, false);
});
