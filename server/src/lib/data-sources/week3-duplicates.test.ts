import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkRemoval,
  type GameRow,
  type ReviewRow,
  WEEK3_SPORTRADAR_IDS,
} from "./week3-duplicates.ts";

const at = new Date("2026-09-20T17:00:00Z");
const copy = (id: string, over: Partial<GameRow> = {}): GameRow => ({
  id: `uuid-${id}`,
  provider: "sportradar",
  providerEventId: id,
  league: "nfl",
  home: "nfl:NE",
  away: "nfl:PIT",
  startsAt: at,
  status: "final",
  homeScore: 20,
  awayScore: 3,
  ...over,
});
const espn = (over: Partial<GameRow> = {}): GameRow =>
  copy("401872946", { id: "uuid-espn", provider: "espn", ...over });

void test("the id list is the 13 distinct copies the report found", () => {
  assert.equal(WEEK3_SPORTRADAR_IDS.length, 13);
  assert.equal(new Set(WEEK3_SPORTRADAR_IDS).size, 13);
});

void test("a copy with one matching ESPN twin and no references passes", () => {
  const r = checkRemoval(
    [copy("a")],
    [espn()],
    [{ table: "markets", column: "event_id", rows: 0 }],
    ["a"],
  );
  assert.equal(r.ok, true, r.problems.join("; "));
  assert.equal(r.pairs[0]?.keep.provider, "espn");
});

void test("it refuses on any doubt", () => {
  const cases: [string, Parameters<typeof checkRemoval>][] = [
    ["missing copy", [[], [espn()], [], ["a"]]],
    ["no twin", [[copy("a")], [], [], ["a"]]],
    ["different score", [[copy("a")], [espn({ homeScore: 21 })], [], ["a"]]],
    [
      "different start",
      [[copy("a")], [espn({ startsAt: new Date(at.getTime() + 60_000) })], [], ["a"]],
    ],
    ["twin not final", [[copy("a")], [espn({ status: "scheduled" })], [], ["a"]]],
    ["two twins", [[copy("a")], [espn(), espn({ id: "uuid-espn-2" })], [], ["a"]]],
    [
      "outside week 3",
      [
        [copy("a", { startsAt: new Date("2026-10-04T17:00:00Z") })],
        [espn({ startsAt: new Date("2026-10-04T17:00:00Z") })],
        [],
        ["a"],
      ],
    ],
    ["another league", [[copy("a", { league: "ncaaf" })], [espn({ league: "ncaaf" })], [], ["a"]]],
    [
      "referenced",
      [
        [copy("a")],
        [espn()],
        [{ table: "forecasts", column: "provider_event_id", rows: 2 }],
        ["a"],
      ],
    ],
    ["an extra row read", [[copy("a"), copy("b")], [espn()], [], ["a"]]],
  ];
  for (const [name, args] of cases) assert.equal(checkRemoval(...args).ok, false, name);
});

const review = (providerEventId: string, over: Partial<ReviewRow> = {}): ReviewRow => ({
  providerEventId,
  chainId: 8453,
  state: "VERIFIED",
  onHold: false,
  ...over,
});
const reviewRef = (rows: number) => [
  { table: "resolution_reviews", column: "provider_event_id", rows },
];

void test("a dormant Base review may stay behind when the ESPN twin has its own", () => {
  const reviews = [review("a"), review("401872946")];
  const r = checkRemoval([copy("a")], [espn()], reviewRef(1), ["a"], reviews);
  assert.equal(r.ok, true, r.problems.join("; "));
});

void test("any other review refuses", () => {
  const twin = review("401872946");
  const cases: [string, ReviewRow[], number][] = [
    ["Arc review", [review("a", { chainId: 5042 }), twin], 1],
    ["resolved", [review("a", { state: "RESOLVED" }), twin], 1],
    ["pending", [review("a", { state: "PENDING_RECONCILIATION" }), twin], 1],
    ["on hold", [review("a", { onHold: true }), twin], 1],
    ["twin has none", [review("a")], 1],
    ["more references than reviews read", [review("a"), twin], 2],
    ["references but no reviews read", [], 1],
  ];
  for (const [name, reviews, rows] of cases)
    assert.equal(
      checkRemoval([copy("a")], [espn()], reviewRef(rows), ["a"], reviews).ok,
      false,
      name,
    );
});
