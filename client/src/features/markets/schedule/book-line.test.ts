import assert from "node:assert/strict";
import { test } from "node:test";

import { bookLineView } from "./book-line.ts";

const team = (name: string, abbreviation: string) => ({ key: abbreviation, name, abbreviation });
const base = {
  status: "scheduled",
  home: team("Denver Nuggets", "DEN"),
  away: team("Portland Trail Blazers", "POR"),
};

void test("a game with no market shows its book's line, visitors first", () => {
  const view = bookLineView(
    { ...base, referenceLine: { homeBps: 7_840, awayBps: 2_160, book: "DraftKings" } },
    false,
  );
  assert.deepEqual(view, {
    title: "DraftKings line",
    parts: [
      { label: "POR", percent: 22 },
      { label: "DEN", percent: 78 },
    ],
  });
});

void test("soccer lists the home side first and adds the Draw", () => {
  const view = bookLineView(
    {
      ...base,
      referenceLine: { homeBps: 4_500, drawBps: 2_700, awayBps: 2_800, book: null },
    },
    true,
  );
  assert.ok(view);
  assert.equal(view.title, "Sportsbook line");
  assert.deepEqual(
    view.parts.map((p) => p.label),
    ["DEN", "POR", "Draw"],
  );
  assert.equal(view.parts[2]?.percent, 27);
});

void test("no line, a market, or a final game shows nothing", () => {
  assert.equal(bookLineView(base, false), null);
  const line = { homeBps: 5_000, awayBps: 5_000, book: "ESPN BET" };
  assert.equal(bookLineView({ ...base, referenceLine: line, liveOdds: true }, false), null);
  assert.equal(bookLineView({ ...base, referenceLine: line, status: "final" }, false), null);
});
