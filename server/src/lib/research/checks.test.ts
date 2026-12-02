/**
 * Task 030 — the "already in Mantua" and "already priced" checks.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseInjuries } from "../adjust/injuries.ts";
import { inMantua, priced, PRICED_THRESHOLD } from "./checks.ts";
import { fixtureGames, fixtureText } from "./research-fake.ts";

const games = fixtureGames();
const rows = parseInjuries(fixtureText("injuries.csv"));
const beckWk11 = { gameIds: ["2026_11_ARI_KC"], teamKeys: ["nfl:ARI"], playerIds: ["00-0041561"] };
const after = Date.parse("2026-11-22T12:00:00Z");
const before = Date.parse("2026-11-18T12:00:00Z");

test("a status Mantua's injury input already holds is reflected; a different one is not", () => {
  const q = inMantua(
    { type: "injury_status", statusClass: "questionable", entities: beckWk11 },
    rows,
    games,
    after,
  );
  assert.equal(q.reflected, "yes");
  assert.match(q.detail, /Questionable/);
  const o = inMantua(
    { type: "injury_status", statusClass: "out", entities: beckWk11 },
    rows,
    games,
    after,
  );
  assert.equal(o.reflected, "no");
  assert.match(o.detail, /says Questionable/);
});

test("before the final report is public, Mantua's input has nothing yet", () => {
  const o = inMantua(
    { type: "injury_status", statusClass: "out", entities: beckWk11 },
    rows,
    games,
    before,
  );
  assert.equal(o.reflected, "no");
  assert.match(o.detail, /no status/);
});

test("lineup is unknown and coaching is not applicable", () => {
  assert.equal(
    inMantua({ type: "lineup", statusClass: null, entities: beckWk11 }, rows, games, after)
      .reflected,
    "unknown",
  );
  assert.equal(
    inMantua({ type: "coaching", statusClass: null, entities: beckWk11 }, rows, games, after)
      .reflected,
    "not_applicable",
  );
});

test("a move past the threshold after publication reads as priced", () => {
  const t = Date.parse("2026-11-23T15:00:00Z");
  const series = [
    { ms: t - 3_600_000, mid: 0.41 },
    { ms: t + 600_000, mid: 0.38 },
    { ms: t + 1_800_000, mid: 0.36 },
  ];
  const p = priced(t, series, "polymarket", t + 3_600_000);
  assert.equal(p.judgement, "moved");
  assert.equal(p.movePoints, -0.05);
  assert.equal(p.threshold, PRICED_THRESHOLD);
  assert.equal(
    priced(
      t,
      [
        { ms: t - 1, mid: 0.4 },
        { ms: t + 1, mid: 0.41 },
      ],
      "polymarket",
      t + 2,
    ).judgement,
    "no_move",
  );
  assert.equal(
    priced(t, [{ ms: t + 1, mid: 0.4 }], "polymarket", t + 2).judgement,
    "no_market_data",
  );
  assert.equal(priced(t, [], null, t + 2).judgement, "no_market_data");
});
