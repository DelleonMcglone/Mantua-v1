import { test } from "node:test";
import assert from "node:assert/strict";
import { dependencyModel, eventGroups, fallbackRhoOf, pairDependence } from "./dependency.ts";
import { EVENTS, event, model, pos } from "./intel-fake.ts";
import { jointRisk } from "./scenario-risk.ts";

const O = { simulations: 20_000, percentile: 0.05 };

void test("the three results of a soccer match exclude each other exactly", () => {
  const ps = [
    pos({ eventId: "m1", outcome: "home", costUsd: 45 }),
    pos({ eventId: "m1", outcome: "draw", costUsd: 27 }),
    pos({ eventId: "m1", outcome: "away", costUsd: 28 }),
  ];
  const [g] = eventGroups(ps, EVENTS);
  // exactly one of the three pays 100, whatever happens: the P&L is 100 − 100 in every outcome
  assert.deepEqual(
    g.byOutcome.map((x) => x.pnlUsd),
    [0, 0, 0],
  );
  assert.equal(g.worstLossUsd, 0);
  assert.equal(g.hedgedShare, 1);
  assert.deepEqual(g.exclusiveOutcomesHeld, ["away", "draw", "home"]);
  // a pairwise-correlation treatment would let all three lose (−100) or all three win (+200)
  const r = jointRisk(ps, EVENTS, new Map(), O);
  assert.equal(r.central.worstSimulatedUsd, 0);
  assert.equal(r.central.badWeekUsd, 0);
  assert.equal(r.central.probabilityOfLoss, 0);
  assert.deepEqual(r.exact, { expectedPnlUsd: 0, worstCaseUsd: 0, bestCaseUsd: 0 });
});

void test("one soccer result held alone loses in the other two, at their probabilities", () => {
  const ps = [pos({ eventId: "m1", outcome: "draw", costUsd: 27 })];
  const [g] = eventGroups(ps, EVENTS);
  assert.deepEqual(
    g.byOutcome.map((x) => x.pnlUsd),
    [-27, 73, -27],
  );
  const r = jointRisk(ps, EVENTS, new Map(), O);
  // P(draw) = 0.27, so the position loses 73% of the time
  assert.ok(Math.abs(r.central.probabilityOfLoss - 0.73) < 0.01);
  assert.equal(r.exact.expectedPnlUsd, 0);
});

void test("two sides of one game offset, and a YES and a NO on one outcome cancel", () => {
  const both = eventGroups(
    [pos({ outcome: "home", costUsd: 60 }), pos({ outcome: "away", costUsd: 40 })],
    EVENTS,
  )[0];
  assert.deepEqual(
    both.byOutcome.map((x) => x.pnlUsd),
    [0, 0],
  );
  const yesNo = eventGroups(
    [pos({ outcome: "home", costUsd: 60 }), pos({ outcome: "home", side: "no", costUsd: 42 })],
    EVENTS,
  )[0];
  assert.deepEqual(
    yesNo.byOutcome.map((x) => x.pnlUsd),
    [-2, -2],
  );
  assert.equal(yesNo.worstLossUsd, 2);
  assert.equal(yesNo.hedgedShare, 0.9804);
});

void test("the same game on two venues is one event and one risk", () => {
  const ps = [
    pos({ outcome: "home", venue: "polymarket", costUsd: 60 }),
    pos({ outcome: "home", venue: "kalshi", costUsd: 61 }),
  ];
  const groups = eventGroups(ps, EVENTS);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].venues, ["kalshi", "polymarket"]);
  assert.deepEqual(groups[0].duplicatedAcrossVenues, [
    { outcome: "home", side: "yes", venues: ["kalshi", "polymarket"] },
  ]);
  assert.equal(groups[0].worstLossUsd, 121);
  assert.equal(groups[0].hedgedShare, 0);
  const r = jointRisk(ps, EVENTS, new Map(), O);
  // they win together or lose together: never one of each
  assert.equal(r.central.badWeekUsd, -121);
  assert.ok(Math.abs(r.central.probabilityOfLoss - 0.4) < 0.01);
  assert.match(dependencyModel(ps, EVENTS).uncertainty.flags.join(" "), /one risk/);
});

void test("a contract's own tie rule is used where it differs from 1 or 0", () => {
  const e = event("t1", "nfl", [0.58, 0.004, 0.416], { outcomes: ["home", "tie", "away"] });
  const [g] = eventGroups(
    [pos({ eventId: "t1", outcome: "home", costUsd: 58, payoutBy: { tie: 0.5 } })],
    [e],
  );
  assert.deepEqual(
    g.byOutcome.map((x) => x.pnlUsd),
    [42, -8, -58],
  );
});

void test("pairs across leagues are unsupported, flagged, and worse in the conservative run", () => {
  const events = ["nfl", "epl", "nba", "nhl", "mlb", "mls", "wnba", "ucl"].map((l, k) =>
    event(`e${String(k)}`, l, [0.5, 0.5]),
  );
  const ps = events.map((e) => pos({ eventId: e.eventId, costUsd: 50 }));
  const d = dependencyModel(ps, events);
  assert.equal(d.pairs.length, 28);
  assert.equal(d.uncertainty.unsupportedPairs, 28);
  assert.equal(d.fallbackRho, 0.1);
  assert.match(d.uncertainty.flags[0], /an assumption, not a measurement/);
  assert.ok(d.pairs.every((p) => p.rho === 0 && /different leagues/.test(p.basis)));
  const r = jointRisk(ps, events, new Map(), O);
  assert.equal(r.conservativeDiffers, true);
  assert.ok(r.conservative.expectedShortfallUsd < r.central.expectedShortfallUsd);
  assert.ok(r.conservative.badWeekUsd <= r.central.badWeekUsd);
  // the assumption changes the tail, not what each event is expected to pay
  assert.ok(Math.abs(r.conservative.expectedPnlUsd - r.central.expectedPnlUsd) < 3);
});

void test("the conservative run assumes positions on opposite sides also lose together", () => {
  const events = ["nfl", "epl", "nba", "nhl", "mlb", "mls"].map((l, k) =>
    event(`e${String(k)}`, l, [0.5, 0.5]),
  );
  const ps = events.map((e, k) =>
    pos({ eventId: e.eventId, outcome: k % 2 ? "away" : "home", costUsd: 50 }),
  );
  const r = jointRisk(ps, events, new Map(), O);
  assert.ok(r.conservative.expectedShortfallUsd < r.central.expectedShortfallUsd);
});

void test("a pair inside one league is supported only by a fitted estimate that is not small", () => {
  const [a, b] = [event("n1", "nfl", [0.5, 0.5]), event("n2", "nfl", [0.5, 0.5])];
  const fitted = pairDependence(a, b, new Map([["nfl", model(0.2)]]));
  assert.deepEqual({ rho: fitted.rho, supported: fitted.supported }, { rho: 0.2, supported: true });
  assert.match(fitted.basis, /version 9, same_week/);
  assert.equal(pairDependence(a, b, new Map([["nfl", model(0.2, true)]])).supported, false);
  assert.equal(pairDependence(a, b, new Map()).supported, false);
  assert.equal(pairDependence(a, b, new Map([["nfl", null]])).supported, false);
  // the fallback is never less than the widest interval bound of a supplied model
  assert.equal(fallbackRhoOf(new Map([["nfl", model(0.2)]])), 0.32);
  // with every pair supported the two runs are one run
  const ps = [pos({ eventId: "n1" }), pos({ eventId: "n2" })];
  const r = jointRisk(ps, [a, b], new Map([["nfl", model(0.2)]]), O);
  assert.equal(r.conservativeDiffers, false);
  assert.deepEqual(r.conservative, r.central);
  assert.deepEqual(r.flags, []);
});

void test("a fitted positive correlation makes the tail worse than independence", () => {
  const events = Array.from({ length: 8 }, (_, k) => event(`n${String(k)}`, "nfl", [0.5, 0.5]));
  const ps = events.map((e) => pos({ eventId: e.eventId }));
  const independent = jointRisk(ps, events, new Map([["nfl", model(0)]]), O);
  const correlated = jointRisk(ps, events, new Map([["nfl", model(0.3)]]), O);
  assert.ok(correlated.central.expectedShortfallUsd < independent.central.expectedShortfallUsd);
});

void test("an event without usable probabilities is never simulated: it is carried at its largest loss", () => {
  const events = [
    event("u1", "epl", null),
    event("u2", "epl", [0.5, 0.3, 0.3]),
    event("g1", "nfl", [0.6, 0.4]),
  ];
  const ps = [
    pos({ eventId: "u1", costUsd: 30 }),
    pos({ eventId: "u2", costUsd: 20 }),
    pos({ eventId: "g1", costUsd: 60 }),
    pos({ eventId: "missing", costUsd: 10 }),
    pos({ eventId: "g1", outcome: "draw", costUsd: 5 }),
  ];
  const d = dependencyModel(ps, events);
  assert.deepEqual(d.uncertainty.unpricedEvents, ["g1", "missing", "u1", "u2"]);
  const reasons = Object.fromEntries(d.groups.map((g) => [g.eventId, g.unpricedReason]));
  assert.equal(reasons["u1"], "no outcome probabilities");
  assert.equal(reasons["u2"], "the outcome probabilities do not sum to one");
  assert.equal(reasons["missing"], "the event is not in the event list");
  assert.equal(reasons["g1"], "a position names an outcome the event does not have");
  const r = jointRisk(ps, events, new Map(), O);
  assert.equal(r.exact.expectedPnlUsd, null);
  assert.equal(r.unpricedWorstLossUsd, 125);
  assert.equal(r.central.badWeekUsd, -125);
  assert.equal(r.central.worstSimulatedUsd, -125);
  assert.equal(r.exact.worstCaseUsd, -125);
});

void test("paper and live positions are never grouped together", () => {
  assert.throws(
    () => eventGroups([pos(), pos({ accountType: "live", accountId: "live-1" })], EVENTS),
    /never combined/,
  );
});

void test("the same inputs and seed replay to identical output; each outcome keeps its probability", () => {
  const ps = [pos({ eventId: "g1" }), pos({ eventId: "m1", outcome: "away", costUsd: 28 })];
  const a = jointRisk(ps, EVENTS, new Map(), { seed: 7, ...O });
  const b = jointRisk([...ps].reverse(), [...EVENTS].reverse(), new Map(), { seed: 7, ...O });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.notEqual(
    JSON.stringify(a),
    JSON.stringify(jointRisk(ps, EVENTS, new Map(), { seed: 8, ...O })),
  );
  assert.equal(a.simulations, 20_000);
  // simulated expectation against the exact one
  assert.ok(Math.abs(a.central.expectedPnlUsd - (a.exact.expectedPnlUsd ?? 0)) < 1.5);
});
