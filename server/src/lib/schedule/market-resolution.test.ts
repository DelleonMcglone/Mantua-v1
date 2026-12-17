import assert from "node:assert/strict";
import test from "node:test";

import { computeMarketId } from "../market-id.ts";
import { assertResolutionCriteria } from "../sports/resolution-criteria.ts";
import type { MarketSubmission, SettlementContext } from "../sports/resolution.ts";
import type { ScheduleEvent } from "./espn-schedule.ts";
import { planScheduleResolution, type OpenGame } from "./market-resolution.ts";

const NOW = 1_797_300_000;
const NBA = { leagueId: "nba", sportId: "basketball" } as const;
const EPL = { leagueId: "epl", sportId: "soccer" } as const;
const ID = "401800001";

const feed = (over: Partial<ScheduleEvent> = {}): ScheduleEvent => ({
  providerEventId: ID,
  startsAt: NOW - 4 * 3600,
  status: "final",
  home: { providerId: "2", key: "nba:BOS", name: "Boston Celtics", abbreviation: "BOS" },
  away: { providerId: "18", key: "nba:NYK", name: "New York Knicks", abbreviation: "NYK" },
  homeScore: 110,
  awayScore: 102,
  seasonType: "regular",
  ...over,
});
const stored = (over: Partial<OpenGame> = {}): OpenGame => ({
  providerEventId: ID,
  outcomes: [0, 1],
  status: "final",
  homeScore: 110,
  awayScore: 102,
  finalDetail: null,
  ...over,
});
const plan = (
  league: typeof NBA | typeof EPL,
  event: ScheduleEvent | null,
  game: OpenGame,
  delayed = false,
) =>
  planScheduleResolution({
    league,
    events: event ? [event] : [],
    fetchedAt: NOW * 1000,
    delayed,
    open: [game],
    nowSeconds: NOW,
    chainId: 5042,
  });
const id = (outcomeIndex: number) =>
  computeMarketId({ providerEventId: ID, marketType: "moneyline", outcomeIndex, chainId: 5042 });
const outcomes = (subs: MarketSubmission[]) =>
  subs.map((s) => [s.marketOutcomeIndex, s.kind, s.outcome]);

/** The first planned submission, with its evidence. */
const first = (subs: MarketSubmission[]): MarketSubmission & { context: SettlementContext } => {
  const s = subs.at(0);
  if (!s?.context) throw new Error("no submission with a context");
  return { ...s, context: s.context };
};

/** Run a planned resolve through the real criteria gate. */
const gate = (s: MarketSubmission) => {
  assert.ok(s.context && s.outcome !== undefined && s.marketOutcomeIndex !== undefined);
  return assertResolutionCriteria({
    marketId: s.marketId,
    marketOutcomeIndex: s.marketOutcomeIndex,
    outcome: s.outcome,
    event: s.context.event,
    secondaryEvent: null,
    corroboration: null,
    policy: s.context.policy,
    confidenceState: "VERIFIED",
    slate: s.context.slate,
    secondarySlate: null,
    ...(s.context.rules ? { rules: s.context.rules } : {}),
    storedEvent: null,
    freezeCompleted: true,
    nowSeconds: NOW,
  });
};

void test("a final game pays the winner's market and settles the other as NO", () => {
  const p = plan(NBA, feed(), stored());
  assert.deepEqual(outcomes(p.submissions), [
    [0, "resolve", 0],
    [1, "resolve", 1],
  ]);
  assert.deepEqual(p.freezes, [id(0), id(1)]);
  assert.equal(p.assessments.length, 1);
  for (const s of p.submissions) assert.equal(gate(s).ok, true);
});

void test("a soccer draw pays the Draw market and settles both sides as NO", () => {
  const p = plan(
    EPL,
    feed({ homeScore: 1, awayScore: 1 }),
    stored({ outcomes: [0, 1, 2], homeScore: 1, awayScore: 1 }),
  );
  assert.deepEqual(outcomes(p.submissions), [
    [0, "resolve", 1],
    [1, "resolve", 1],
    [2, "resolve", 0],
  ]);
  assert.equal(p.submissions[2]?.marketId, id(2));
  for (const s of p.submissions) assert.equal(gate(s).ok, true);
});

void test("a soccer win settles the Draw market as NO", () => {
  const p = plan(
    EPL,
    feed({ homeScore: 2, awayScore: 0 }),
    stored({ outcomes: [0, 1, 2], homeScore: 2, awayScore: 0 }),
  );
  assert.deepEqual(outcomes(p.submissions), [
    [0, "resolve", 0],
    [1, "resolve", 1],
    [2, "resolve", 1],
  ]);
  for (const s of p.submissions) assert.equal(gate(s).ok, true);
});

void test("a soccer game past regular time is held, and the gate would refuse it too", () => {
  const p = plan(
    EPL,
    feed({ homeScore: 2, awayScore: 1, finalDetail: "AET" }),
    stored({ outcomes: [0, 1, 2], homeScore: 2, awayScore: 1, finalDetail: "AET" }),
  );
  assert.equal(p.submissions.length, 0);
  assert.equal(p.held.length, 1);
  // Even a submission forced past the planner does not get through.
  const forced = first(
    plan(
      EPL,
      feed({ homeScore: 2, awayScore: 1 }),
      stored({ outcomes: [0, 1, 2], homeScore: 2, awayScore: 1 }),
    ).submissions,
  );
  const verdict = gate({
    ...forced,
    context: { ...forced.context, rules: { drawOutcome: true, finalDetail: "AET" } },
  });
  assert.equal(verdict.ok, false);
  assert.deepEqual(
    verdict.failed.map((c) => c.name),
    ["result_basis"],
  );
});

void test("the gate refuses a level score where there is no draw", () => {
  const s = first(plan(NBA, feed(), stored()).submissions);
  const verdict = gate({
    ...s,
    context: { ...s.context, event: { ...s.context.event, homeScore: 100, awayScore: 100 } },
  });
  assert.equal(verdict.ok, false);
});

void test("the gate refuses a draw paid on the wrong market", () => {
  const s = first(
    plan(
      EPL,
      feed({ homeScore: 1, awayScore: 1 }),
      stored({ outcomes: [0, 1, 2], homeScore: 1, awayScore: 1 }),
    ).submissions,
  );
  const verdict = gate({ ...s, outcome: 0 }); // home market YES on a draw
  assert.equal(verdict.ok, false);
  assert.ok(verdict.failed.some((c) => c.name === "outcome_mapping"));
});

void test("nothing resolves until the stored game says the same final", () => {
  for (const game of [
    stored({ status: "in_progress" }),
    stored({ homeScore: 108 }),
    stored({ finalDetail: "Final/OT" }),
  ]) {
    const p = plan(NBA, feed(), game);
    assert.equal(p.submissions.length, 0);
    assert.equal(p.held.length, 1);
    // The game is over either way, so its markets still close.
    assert.equal(p.freezes.length, 2);
  }
});

void test("overtime counts when both reads show it", () => {
  const p = plan(NBA, feed({ finalDetail: "Final/OT" }), stored({ finalDetail: "Final/OT" }));
  assert.equal(p.submissions.length, 2);
  for (const s of p.submissions) assert.equal(gate(s).ok, true);
});

void test("a stale read freezes a final game and settles nothing", () => {
  const p = plan(NBA, feed(), stored(), true);
  assert.equal(p.submissions.length, 0);
  assert.equal(p.assessments.length, 0);
  assert.equal(p.freezes.length, 2);
});

void test("review F-3: one feed read never voids; the stored game must agree", () => {
  const p = plan(
    EPL,
    (({ homeScore: _h, awayScore: _a, ...rest }) => rest)(
      feed({ status: "cancelled", startsAt: NOW + 3600 }),
    ),
    stored({ outcomes: [0, 1, 2], status: "scheduled", homeScore: null, awayScore: null }),
  );
  assert.equal(p.submissions.length, 0);
  assert.match(p.held.at(0)?.reason ?? "", /void not confirmed/);
});

void test("a cancelled game voids every one of its markets", () => {
  const p = plan(
    EPL,
    (({ homeScore: _h, awayScore: _a, ...rest }) => rest)(
      feed({ status: "cancelled", startsAt: NOW + 3600 }),
    ),
    stored({ outcomes: [0, 1, 2], status: "cancelled", homeScore: null, awayScore: null }),
  );
  assert.deepEqual(outcomes(p.submissions), [
    [undefined, "void", undefined],
    [undefined, "void", undefined],
    [undefined, "void", undefined],
  ]);
  assert.equal(p.freezes.length, 0);
});

void test("a game in play is left alone; one past the 12 hour backstop closes", () => {
  const live = plan(
    NBA,
    feed({ status: "in_progress", startsAt: NOW - 3600 }),
    stored({ status: "in_progress" }),
  );
  assert.deepEqual([live.freezes.length, live.submissions.length, live.held.length], [0, 0, 0]);
  const stuck = plan(
    NBA,
    feed({ status: "in_progress", startsAt: NOW - 13 * 3600 }),
    stored({ status: "in_progress" }),
  );
  assert.equal(stuck.freezes.length, 2);
  assert.equal(stuck.submissions.length, 0);
});

void test("a game missing from the feed read is held; only unsettled markets are touched", () => {
  const missing = plan(NBA, null, stored());
  assert.deepEqual(
    missing.held.map((h) => h.providerEventId),
    [ID],
  );
  const one = plan(NBA, feed(), stored({ outcomes: [1] }));
  assert.deepEqual(outcomes(one.submissions), [[1, "resolve", 1]]);
});

test("review F-4: schedule resolves carry the game's winner, so a corrected final gets its own window", async () => {
  const { windowOutcome } = await import("../sports/resolution.ts");
  const home = plan(NBA, feed(), stored()).submissions;
  assert.ok(home.length > 0);
  assert.ok(home.every((s) => windowOutcome(s) === "winner:0"));
  // ESPN corrects the final; the stored game agrees.
  const flipped = plan(
    NBA,
    feed({ homeScore: 100, awayScore: 102 }),
    stored({ homeScore: 100, awayScore: 102 }),
  ).submissions;
  assert.ok(flipped.length > 0);
  assert.ok(flipped.every((s) => windowOutcome(s) === "winner:1"));
});
