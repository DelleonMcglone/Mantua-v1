/** The shared NFL reads: every field on the card, the credits included. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pillFor } from "../../agent/source-pills.ts";
import type { FactCard } from "./fact-card.ts";
import { factCardFor } from "./fact-tables.ts";
import { NFL_FACTS } from "./nfl-fixtures.ts";

type Tool = keyof typeof NFL_FACTS;
const TOOLS = Object.keys(NFL_FACTS) as Tool[];
const seen = (c: FactCard): string =>
  [
    c.title,
    ...c.pairs.map((p) => `${p.label}: ${p.value}`),
    ...c.facts,
    ...c.tables.flatMap((t) => [
      t.heading,
      t.columns.map((x) => x.label).join(" | "),
      ...t.rows.map((r) => r.join(" | ")),
    ]),
    ...c.notes,
  ].join("\n");
function shown(tool: Tool, data: unknown = NFL_FACTS[tool]): string {
  const c = factCardFor(tool, data, { charted: false });
  assert.ok(c !== null && c !== "covered", `${tool} has a card`);
  return seen(c);
}
const has = (s: string, ...parts: string[]): void => {
  for (const p of parts) assert.ok(s.includes(p), `shows "${p}" in:\n${s}`);
};

void describe("the NFL reads", () => {
  for (const tool of TOOLS) {
    void it(`${tool}: credits every source, and draws no raw value`, () => {
      const s = shown(tool);
      has(s, "Data from nflverse (nflverse.com), licensed under CC BY 4.0.");
      for (const credit of NFL_FACTS[tool].sources) has(s, credit);
      assert.doesNotMatch(s, /\{|undefined|null|NaN|—|%%|\d{4}-\d{2}-\d{2}/);
    });
    void it(`${tool}: a damaged result never throws`, () => {
      for (const k of Object.keys(NFL_FACTS[tool]))
        for (const v of [null, 7, "x", [], {}, [null], [{}]]) {
          const c = factCardFor(tool, { ...NFL_FACTS[tool], [k]: v }, { charted: false });
          if (c !== null && c !== "covered") assert.doesNotMatch(seen(c), /undefined|NaN|\[object/);
        }
      assert.equal(factCardFor(tool, { status: "ok" }, { charted: false }), null);
    });
    void it(`${tool}: says the server's own note when there is nothing`, () => {
      has(
        shown(tool, { status: "not_found", note: '"Gulls" fits more than one NFL team: A, B.' }),
        '"Gulls" fits more than one NFL team: A, B.',
      );
      has(
        shown(tool, { status: "unavailable", note: "Mantua holds no NFL schedule right now." }),
        "Mantua holds no NFL schedule right now.",
      );
    });
    void it(`${tool}: has a pill`, () => {
      assert.equal(pillFor(tool)?.provider, "Mantua");
    });
  }
  void it("research shows both teams, the next game's prices, the history and the weather", () => {
    has(
      shown("nfl_research"),
      "Harbor Gulls | 9-3 | AFC North | 1 | 3 | −12",
      "Mesa Foxes | 6-5-1",
      "Dec 6, 2026 | 13 | Stone Bears | Away | Won 24-17",
      "Harbor Gulls: season averages, 12 games",
      "Points a game | 24.1 | 19.8",
      "Passing yards a game | 230.4 | –",
      "Next game: Mesa Foxes at Harbor Gulls",
      "Kickoff: Thursday, December 10, 2026 at 8:15 PM ET",
      "Sportsbook consensus: Mesa Foxes 38.8%, Harbor Gulls 61.2%",
      "Moved 3.2 points toward the Harbor Gulls since it was first recorded.",
      "First recorded: Mesa Foxes 42%, Harbor Gulls 58%",
      "First recorded at: Monday, December 7, 2026 at 9:00 AM ET",
      "Sportsbooks: 9",
      "Sportsbook line as of: Thursday, December 10, 2026 at 12:00 PM ET",
      "Polymarket: Mesa Foxes 36.5%, Harbor Gulls 63.5%",
      "Polymarket liquidity: $434,000",
      "Polymarket volume: $1,200,500",
      "Polymarket price as of: Thu, Dec 10, 12:00 PM ET",
      "Harbor Gulls | River Hawks | 15 | Sunday, December 20, 2026 at 1:00 PM ET | Not started | Neutral",
      "The Harbor Gulls lead 12-9 since 1999.",
      "Weather: 38°F with light wind at kickoff.",
      "No live scores, injuries, lineups or player statistics",
    );
  });
  void it("says Polymarket did not answer, or has no market, and that no game is left", () => {
    const { polymarket: _p, ...unpriced } = NFL_FACTS.nfl_research.nextGame;
    const silent = "Polymarket did not answer just now.";
    has(
      shown("nfl_research", { ...NFL_FACTS.nfl_research, nextGame: unpriced, polymarket: silent }),
      silent,
    );
    has(
      shown("nfl_research", {
        ...NFL_FACTS.nfl_research,
        nextGame: { ...unpriced, polymarket: null, sportsbookConsensus: null },
      }),
      "Polymarket: No market found for this game",
      "Sportsbook consensus: Not recorded for this game yet",
    );
    has(
      shown("nfl_research", { ...NFL_FACTS.nfl_research, nextGame: null, opponent: null }),
      "No game is left on this season's recorded schedule.",
    );
  });
  void it("a week shows every game, its result or its prices", () => {
    has(
      shown("nfl_week"),
      "NFL week 14, 2026 season",
      "38.8% | 61.2% | 36.5% | 63.5%",
      "River Hawks | Stone Bears | 14 (playoffs)",
      "Stone Bears 20, River Hawks 23",
    );
  });
  void it("the table is one table a division", () => {
    has(
      shown("nfl_table"),
      "AFC North",
      "1 | Harbor Gulls | 9-3 | 289 | 238 | +51 | 3",
      "NFC West",
      "official tiebreak may differ",
    );
  });
});
