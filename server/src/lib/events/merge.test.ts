/**
 * Task 031 — deduplication across streams and runs, events touching
 * several games, and the severity rules.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { marketSignals } from "./detect-market.ts";
import { newsSignals } from "./detect-news.ts";
import { statusSignals } from "./detect-status.ts";
import { unexplainedSignals } from "./detect-unexplained.ts";
import { feed, finding, must, NOW, obs } from "./events-fake.ts";
import { mergeSignals } from "./merge.ts";
import { classify, severityOf } from "./severity.ts";
import { S1 } from "./settings.ts";

const s = S1();
const news = newsSignals([finding("F-a", "high")], s, new Map([["00-QB", "QB"]]), NOW);
const status = statusSignals([obs("out", NOW - 300_000)], new Map(), NOW, s);

test("news that comes before the official status joins it as one event with both sources", () => {
  const [e] = mergeSignals([...news, ...status], [], s);
  assert.ok(e);
  assert.equal(e.signals.length, 2);
  assert.deepEqual(
    e.signals.map((x) => x.stream),
    ["news", "status"],
  );
  assert.equal(e.publishedMs, news[0]?.publishedMs, "the earliest publication");
  assert.equal(mergeSignals([...news, ...status], [], s).length, 1);
});

test("a later run's matching signal is the logged event's next version, not a new event", () => {
  const [first] = mergeSignals(news, [], s);
  assert.ok(first);
  const [again] = mergeSignals(status, [first], s);
  assert.equal(again.id, first.id);
  assert.equal(again.version, 2);
  assert.deepEqual(mergeSignals(news, [first], s), [], "the same signal again adds nothing");
});

test("a different status, or a contradiction, is a different event", () => {
  const avail = statusSignals([obs("available", NOW)], new Map([["00-QB|G1", "out"]]), NOW, s);
  assert.equal(mergeSignals([...status, ...avail], [], s).length, 2);
});

test("an event on several games (a trade) keeps every game", () => {
  const two = {
    ...must(status[0]),
    entities: { ...must(status[0]).entities, gameIds: ["G1", "G2"] },
  };
  const [e] = mergeSignals([two], [], s);
  assert.deepEqual(e.entities.gameIds, ["G1", "G2"]);
});

test("an unexplained move replaces the plain move it came from", () => {
  const m = marketSignals([feed({ jumpTo: 0.47 })], [], NOW - 600_000, NOW, s);
  const e = mergeSignals([...m, ...unexplainedSignals(m, [], s)], [], s);
  assert.deepEqual(
    e.map((x) => x.type),
    ["unexplained_move"],
  );
});

test("severity rules: quarterback, open position, move sizes, venue issues", () => {
  const [qb] = mergeSignals(status, [], s);
  assert.ok(qb);
  assert.equal(severityOf(qb, new Set(), s).rule, "S-1 quarterback status");
  const wr = must(mergeSignals([{ ...must(status[0]), position: "WR" }], [], s)[0]);
  assert.deepEqual(severityOf(wr, new Set(), s), { severity: "low", rule: "S-6 news or status" });
  assert.deepEqual(severityOf(wr, new Set(), s, new Set(["G1"])), {
    severity: "medium",
    rule: "S-6 news or status",
  });
  assert.deepEqual(severityOf(wr, new Set(["G1"]), s), {
    severity: "high",
    rule: "S-2 open position",
  });
  const big = mergeSignals(
    marketSignals([feed({ jumpTo: 0.52 })], [], NOW - 600_000, NOW, s),
    [],
    s,
  ).find((x) => x.type === "market_move");
  assert.ok(big);
  assert.deepEqual(severityOf(big, new Set(), s), { severity: "high", rule: "S-4 price move" });
  const u = must(
    mergeSignals(
      unexplainedSignals(marketSignals([feed({ jumpTo: 0.46 })], [], NOW - 600_000, NOW, s), [], s),
      [],
      s,
    )[0],
  );
  assert.deepEqual(severityOf(u, new Set(), s), {
    severity: "medium",
    rule: "S-3 unexplained move",
  });
});

test("classify adds the reaction since the event and a one-line summary", () => {
  const [e] = mergeSignals([...news, ...status], [], s);
  const series = new Map([
    [
      "G1",
      [
        { ms: NOW - 3_600_000, mid: 0.42 },
        { ms: NOW, mid: 0.38 },
      ],
    ],
  ]);
  const c = classify(must(e), new Set(), series, s, NOW);
  assert.equal(c.reaction.judgement, "moved");
  assert.equal(c.reaction.movePoints, -0.04);
  assert.match(c.summary, /\(2 sources\)$/);
});
