/**
 * Task 031 — each detector on fixture streams: news from research
 * findings, official status changes, market price, spread, depth and
 * volume changes, an outage that must not look like a price move, and
 * unexplained moves.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { marketSignals, type ContractFeed } from "./detect-market.ts";
import { newsSignals } from "./detect-news.ts";
import { statusSignals, type StatusObservation } from "./detect-status.ts";
import { unexplainedSignals } from "./detect-unexplained.ts";
import { feed, finding, NOW, obs } from "./events-fake.ts";
import { S1 } from "./settings.ts";

const s = S1();

test("news: findings at or above medium importance become signals; low ones do not", () => {
  const sig = newsSignals(
    [finding("F-a", "high"), finding("F-b", "medium"), finding("F-c", "low", "coaching")],
    s,
    new Map([["00-QB", "QB"]]),
    NOW,
  );
  assert.deepEqual(
    sig.map((x) => x.source.id),
    ["F-a@1", "F-b@1"],
  );
  assert.equal(sig[0]?.position, "QB");
  assert.equal(sig[0]?.stream, "news");
  const retracted = newsSignals(
    [{ ...finding("F-d", "high"), status: "retracted" }],
    s,
    new Map(),
    NOW,
  );
  assert.match(retracted[0]?.detail ?? "", /^retracted:/);
});

test("status: a new designation or a change is a signal; the same status again is not", () => {
  const o: StatusObservation[] = [
    obs("questionable", NOW - 3_600_000),
    obs("questionable", NOW - 1_800_000),
    obs("out", NOW - 600_000),
  ];
  const sig = statusSignals(o, new Map(), NOW, s);
  assert.deepEqual(
    sig.map((x) => x.statusClass),
    ["questionable", "out"],
  );
  assert.match(sig[1]?.detail ?? "", /questionable → Out \(starting quarterback status\)/);
  assert.equal(statusSignals([obs("out", NOW)], new Map([["00-QB|G1", "out"]]), NOW, s).length, 0);
  assert.equal(
    statusSignals([obs("available", NOW)], new Map([["00-QB|G1", "out"]]), NOW, s)[0]?.statusClass,
    "available",
  );
});

test("market: a 4-point jump in 15 minutes is a price event, signed in home-win terms", () => {
  const f = feed({ jumpTo: 0.46, home: false });
  const [p] = marketSignals([f], [], NOW - 600_000, NOW, s).filter((x) => x.measure === "price");
  assert.equal(p.type, "market_move");
  assert.equal(p.magnitude, -0.04, "away-team contract up 4 points is home down 4");
  assert.equal(
    marketSignals([feed({ jumpTo: 0.43 })], [], NOW - 600_000, NOW, s).filter(
      (x) => x.measure === "price",
    ).length,
    0,
  );
});

test("market: an outage near the change makes it a venue issue, not a price move", () => {
  const sig = marketSignals(
    [feed({ jumpTo: 0.46 })],
    [{ ms: NOW - 200_000, venue: "polymarket", contractId: null, kind: "disconnected" }],
    NOW - 600_000,
    NOW,
    s,
  );
  assert.ok(sig.length > 0 && sig.every((x) => x.type === "venue_issue"));
  assert.deepEqual(unexplainedSignals(sig, [], s), [], "an outage is never an unexplained move");
});

test("market: spread widening, depth drop and a volume spike", () => {
  const f: ContractFeed = feed({
    jumpTo: 0.42,
    lastSpread: 0.08,
    lastDepth: 100,
    recentVolume: 2_000,
  });
  const kinds = marketSignals([f], [], NOW - 600_000, NOW, s)
    .map((x) => x.measure)
    .sort();
  assert.deepEqual(kinds, ["depth", "spread", "volume"]);
  const quiet = feed({ jumpTo: 0.42, recentVolume: 200 });
  assert.deepEqual(
    marketSignals([quiet], [], NOW - 600_000, NOW, s),
    [],
    "few trades are not a spike",
  );
});

test("unexplained: a price move with no news or status on the game nearby is flagged", () => {
  const [move] = marketSignals([feed({ jumpTo: 0.47 })], [], NOW - 600_000, NOW, s);
  assert.ok(move);
  const [u] = unexplainedSignals([move], [], s);
  assert.equal(u.type, "unexplained_move");
  assert.match(u.detail, /the market may know something Mantua doesn't/);
  const news = newsSignals(
    [{ ...finding("F-a", "high"), publishedMs: move.eventMs - 3_600_000 }],
    s,
    new Map(),
    NOW,
  );
  assert.deepEqual(unexplainedSignals([move], news, s), [], "news an hour before explains it");
  const late = newsSignals(
    [{ ...finding("F-a", "high"), publishedMs: move.eventMs + 3_600_000 }],
    s,
    new Map(),
    NOW,
  );
  assert.equal(unexplainedSignals([move], late, s).length, 1, "news an hour after does not");
});
