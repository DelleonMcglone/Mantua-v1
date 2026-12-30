/** The Sports Agent's own tools as facts: what each card holds, and what it never does. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_FACTS,
  COMBO_OVER_LIMIT,
  COMBO_PREVIEW_ID,
  MARKETS,
  NAMED,
} from "./agent-fixtures.ts";
import type { FactCard, FactContext } from "./fact-card.ts";
import { factCardFor } from "./fact-tables.ts";
import {
  gameName,
  gamesNamed,
  learnNamed,
  learnNames,
  marketName,
  namedMarket,
  namedSide,
  NO_NAMES,
  sideName,
} from "./known-names.ts";

type Tool = keyof typeof AGENT_FACTS;
const names = learnNames(NO_NAMES, MARKETS);

function cardOf(tool: string, data: unknown, ctx: Partial<FactContext> = {}): FactCard {
  const c = factCardFor(tool, data, { charted: false, names, ...ctx });
  assert.ok(c !== null && c !== "covered", `${tool} has a card`);
  return c;
}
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
const has = (tool: Tool, data: unknown, ...parts: string[]): void => {
  const s = seen(cardOf(tool, data));
  for (const p of parts) assert.ok(s.includes(p), `${tool} shows "${p}" in:\n${s}`);
};

void describe("every agent tool's card", () => {
  for (const tool of Object.keys(AGENT_FACTS) as Tool[]) {
    void it(`${tool}: no ids, raw data, model instructions or em dashes`, () => {
      for (const known of [names, NO_NAMES]) {
        const c = cardOf(tool, AGENT_FACTS[tool], { names: known });
        assert.doesNotMatch(
          seen(c),
          /40170050|0x[0-9a-f]|evt-row|\{|undefined|null|NaN|bps|Bps|Never|Tell the user|Pass the|owner|—|\bedge\b|\bArc\b/,
        );
      }
    });
    void it(`${tool}: a damaged result never throws, nor offers a Confirm it cannot explain`, () => {
      const good: Record<string, unknown> = AGENT_FACTS[tool];
      const damaged = Object.keys(good).flatMap((k) =>
        [null, 7, "x", [], {}, [null], [{}]].map((v) => ({ ...good, [k]: v })),
      );
      for (const d of [null, undefined, 3, "x", [], {}, { status: "ok" }, ...damaged]) {
        const c = factCardFor(tool, d, { charted: false });
        if (c === null || c === "covered") continue;
        assert.doesNotMatch(seen(c), /undefined|NaN|\[object/);
        assert.ok(c.pairs.length + c.facts.length + c.tables.length + c.notes.length > 0);
        if (c.confirm) {
          assert.equal(c.tables[0]?.rows.length, 2, "every leg is shown");
          for (const label of ["Stake", "Pays if every leg wins", "Fee"])
            assert.ok(
              c.pairs.some((p) => p.label.startsWith(label)),
              label,
            );
        }
      }
    });
  }
});

void describe("markets", () => {
  void it("names a market that a result carries only by id", () => {
    has(
      "get_market_price",
      AGENT_FACTS.get_market_price,
      "Market price: Harbor Gulls to beat Mesa Foxes",
      "Price: 60.0%",
      "Price is: Mantua market",
    );
    const unnamed = cardOf("get_market_price", AGENT_FACTS.get_market_price, { names: NO_NAMES });
    assert.equal(unnamed.title, "Market price: The home side to win");
  });
  void it("shows the search with its prices and how many more there are", () => {
    has("mantua_search_markets", AGENT_FACTS.mantua_search_markets, "Mesa Foxes | Harbor Gulls");
    const c = cardOf("mantua_search_markets", AGENT_FACTS.mantua_search_markets);
    assert.equal(c.tables[0].more, 2);
    has("mantua_search_markets", { rows: [], total: 0 }, "No game matches that search.");
  });
  void it("never gives the Draw market a team's name", () => {
    const draw = { ...MARKETS.markets[0], outcomeIndex: 2, outcomeLabel: "Mesa Foxes" };
    const c = cardOf("mantua_get_market", { ...MARKETS, markets: [draw] });
    assert.equal(c.tables[0].rows[0][0], "Draw");
  });
  void it("says a price is missing, and leaves a charted history to its chart", () => {
    has(
      "get_market_price",
      {
        status: "unavailable",
        market: { state: "OPEN", outcomeIndex: 1, openingProbability: 0.4 },
      },
      "No price is recorded for this market yet.",
      "Opening price: 40.0%",
    );
    const history = AGENT_FACTS.get_market_history;
    assert.equal(factCardFor("get_market_history", history, { charted: true }), "covered");
    has("get_market_history", history, "Change over these prices: +2.0 points", "58.0%");
  });
  void it("says why a comparison or the posts are empty, in a reader's words", () => {
    has(
      "mantua_compare_markets",
      AGENT_FACTS.mantua_compare_markets,
      "No game for Stone Bears was found in the next 72 hours, so there is nothing to compare.",
    );
    has(
      "mantua_social_posts",
      AGENT_FACTS.mantua_social_posts,
      "X is not connected.",
      "No posts were found on Reddit.",
    );
  });
});

void describe("the combo", () => {
  void it("shows the legs, the odds, the stake, the payout and the fee, and offers Confirm", () => {
    const c = cardOf("mantua_build_combo", AGENT_FACTS.mantua_build_combo);
    has(
      "mantua_build_combo",
      AGENT_FACTS.mantua_build_combo,
      "Harbor Gulls to beat Mesa Foxes | 60.0%",
      "River Hawks to beat Stone Bears | 50.0%",
      "Stake: $10.00",
      "Combined odds: 3.12x",
      "Pays if every leg wins: $31.25",
      "Same legs as separate tickets: $0.07 fee",
    );
    assert.deepEqual(c.confirm, { label: "Confirm combo", previewId: COMBO_PREVIEW_ID });
  });
  void it("gives every reason and no Confirm when it is refused", () => {
    const over = cardOf("mantua_build_combo", COMBO_OVER_LIMIT);
    assert.equal(over.confirm, undefined);
    assert.match(seen(over), /Stake \$10\.00 is over your \$5\.00 combo limit\./);
    // The preview id alone is not leave to confirm.
    const gated = { ...COMBO_OVER_LIMIT, previewId: COMBO_PREVIEW_ID };
    assert.equal(cardOf("mantua_build_combo", gated).confirm, undefined);
    has("mantua_build_combo", { ok: false, reasons: ["combos are off"] }, "Combos are off.");
    has(
      "mantua_build_combo",
      {
        ok: false,
        violations: [{ code: "SAME_GAME", marketId: "0xfeed", detail: "two legs share a game" }],
        legs: AGENT_FACTS.mantua_build_combo.legs,
        rationale: [],
      },
      "Two legs share a game.",
      "River Hawks to beat Stone Bears",
    );
  });
  void it("offers Confirm only on a market that is open, or that this combo opens", () => {
    const combo = AGENT_FACTS.mantua_build_combo;
    const confirm = (over: object) =>
      cardOf("mantua_build_combo", { ...combo, ...over }).confirm !== undefined;
    assert.equal(confirm({ marketState: null, exists: false, source: "planned" }), true);
    for (const over of [
      { deployed: false },
      { deployed: null },
      { marketState: "HALTED" },
      { marketState: undefined },
    ])
      assert.equal(confirm(over), false, JSON.stringify(over));
  });
  void it("offers no Confirm on a leg without its opponent, its side or its start", () => {
    const combo = AGENT_FACTS.mantua_build_combo;
    const over = (leg: object) =>
      cardOf("mantua_build_combo", {
        ...combo,
        legs: [combo.legs[0], { ...combo.legs[1], ...leg }],
      });
    for (const bad of [{ opponentName: null }, { kickoffAt: null }, { outcomeIndex: 2 }]) {
      assert.equal(over(bad).confirm, undefined);
      assert.match(seen(over(bad)), /could not name every game/);
    }
    const draw = over({ outcomeIndex: 2, teamName: "Draw (River Hawks v Stone Bears)" });
    assert.match(seen(draw), /Draw, River Hawks v Stone Bears \|/);
    assert.ok(draw.confirm);
  });
  void it("does not round what is staked, paid or charged", () => {
    const c = cardOf("mantua_build_combo", {
      ...AGENT_FACTS.mantua_build_combo,
      stakeRaw: "10123456",
      potentialPayoutRaw: "31639999",
      fee: { feeUsdcRaw: "50617", feePips: 5000, ratePips: 5000, playoffs: false },
    });
    assert.match(seen(c), /Stake: \$10\.123456\n/);
    assert.match(seen(c), /Pays if every leg wins: \$31\.639999\n/);
    assert.match(seen(c), /Position: \$10\.072839\nFee: \$0\.050617\n/);
  });
  void it("a placed combo lists the legs and stake it was quoted with", () => {
    const known = learnNames(NO_NAMES, AGENT_FACTS.mantua_build_combo);
    assert.equal(learnNames(known, AGENT_FACTS.mantua_build_combo), known);
    const c = cardOf("mantua_execute_combo", AGENT_FACTS.mantua_execute_combo, {
      names: known,
      args: { confirmationId: "c1" },
    });
    assert.match(seen(c), /Stake: \$10\.00/);
    assert.match(seen(c), /River Hawks to beat Stone Bears/);
  });
  void it("cannot be confirmed when a leg or the payout is unreadable", () => {
    const combo = AGENT_FACTS.mantua_build_combo;
    for (const bad of [{ legs: [combo.legs[0], {}] }, { potentialPayoutRaw: null }, { fee: null }])
      assert.equal(
        factCardFor("mantua_build_combo", { ...combo, ...bad }, { charted: false }),
        null,
      );
  });
  void it("links the transaction of a placed combo and of a job", () => {
    const placed = cardOf("mantua_execute_combo", AGENT_FACTS.mantua_execute_combo, {
      args: { stakeUsd: 10 },
    });
    assert.match(seen(placed), /Stake: \$10\.00/);
    assert.equal(placed.tx?.hash, AGENT_FACTS.mantua_execute_combo.txHash);
    assert.equal(
      cardOf("fund_job", AGENT_FACTS.fund_job).tx?.hash,
      AGENT_FACTS.fund_job.fundTxHash,
    );
  });
});

void describe("positions, exits and limits", () => {
  void it("shows a position, or that there is none", () => {
    has(
      "mantua_get_position",
      AGENT_FACTS.mantua_get_position,
      "Harbor Gulls to win | YES | 40 | 60.0% | 55.0% | $24.00 | +$2.00",
    );
    has(
      "mantua_get_position",
      { positions: [], totals: { count: 0, valueUsd: 0, pnlUsd: 0, unpriced: 0 } },
      "holds no position in this market",
    );
  });
  void it("shows a size, an armed exit and the list of exits", () => {
    has(
      "mantua_size_position",
      AGENT_FACTS.mantua_size_position,
      "−10 pts | 50.0% | $16.67 | −$3.33",
    );
    has("mantua_arm_exit", AGENT_FACTS.mantua_arm_exit, "Take profit when YES reaches 70.0%");
    has(
      "mantua_list_exits",
      AGENT_FACTS.mantua_list_exits,
      "Harbor Gulls to beat Mesa Foxes | Armed | YES | 70.0% | 40.0% | $25.00",
    );
    has("mantua_list_exits", { strategies: [] }, "No exit is armed.");
  });
  void it("shows the limits, and a refused cap in place of the server's instruction", () => {
    has("mantua_get_policy", AGENT_FACTS.mantua_get_policy, "Largest trade: $25.00", "NFL, NBA");
    has("manage_wallet", AGENT_FACTS.manage_wallet, "raise my daily cap to $200", "$50.00");
  });
  void it("shows a player's figures and a job's state", () => {
    has("get_player_stats", AGENT_FACTS.get_player_stats, "Sam Rivers", "Passing yards | 3120");
    has("get_job_status", { jobId: "9", exists: false }, "There is no job with this number.");
  });
});

const stated = learnNamed(NO_NAMES, NAMED);

void describe("the server's own names", () => {
  void it("name a side, its game and its start, with no earlier result", () => {
    assert.deepEqual(namedMarket(stated, "0xFEED02"), {
      side: "Mesa Foxes",
      game: "Mesa Foxes at Harbor Gulls, Thu, Dec 10, 8:15 PM ET",
      line: "Mesa Foxes to beat Harbor Gulls, Thu, Dec 10, 8:15 PM ET",
    });
    assert.equal(namedSide(stated, "401700501", 2)?.side, "Draw, Harbor Gulls v Mesa Foxes");
    const c = cardOf("get_market_price", AGENT_FACTS.get_market_price, { names: stated });
    assert.equal(c.title, "Market price: Harbor Gulls to beat Mesa Foxes");
    assert.match(seen(c), /Game: Mesa Foxes at Harbor Gulls, Thu, Dec 10/);
  });
  void it("replace what a result was read to say, which alone never counts as named", () => {
    const wrong = learnNames(NO_NAMES, {
      providerEventId: "401700501",
      homeTeam: "Mesa Foxes",
      awayTeam: "Harbor Gulls",
    });
    assert.equal(namedSide(wrong, "401700501", 0), null);
    assert.equal(gameName(learnNamed(wrong, NAMED), "401700501"), "Mesa Foxes at Harbor Gulls");
    assert.equal(learnNamed(stated, NAMED), stated);
    assert.equal(learnNamed(stated, undefined), stated);
  });
  void it("one id for two games names neither, and a damaged entry is left out", () => {
    const two = learnNamed(NO_NAMES, [...NAMED, { ...NAMED[0], homeTeam: "River Hawks" }]);
    assert.equal(namedSide(two, "401700501", 0), null);
    const damaged = [{ ...NAMED[0], startsAt: "soon" }, null] as unknown as typeof NAMED;
    assert.equal(learnNamed(NO_NAMES, damaged), NO_NAMES);
    assert.deepEqual(gamesNamed(NAMED), ["Mesa Foxes at Harbor Gulls, Thu, Dec 10, 8:15 PM ET"]);
  });
});

void describe("known names", () => {
  void it("learns games and markets, and keeps its identity when it learns nothing", () => {
    assert.equal(gameName(names, "401700501"), "Mesa Foxes at Harbor Gulls");
    assert.equal(marketName(names, "0xFEED02"), "Mesa Foxes to beat Harbor Gulls");
    assert.equal(learnNames(names, MARKETS), names);
    assert.equal(learnNames(names, null), names);
  });
  void it("never answers with an id", () => {
    assert.equal(gameName(names, "401700999"), null);
    assert.equal(marketName(names, "0xdead"), null);
    assert.equal(sideName(names, "401700999", 0), "Home side");
    assert.equal(sideName(names, "401700501", 2), "Draw, Harbor Gulls v Mesa Foxes");
    assert.equal(sideName(names, "401700999", 2), "Draw");
  });
  void it("reads home and away from every wording, and never lends a game to another's row", () => {
    const from = (d: unknown) => learnNames(NO_NAMES, d);
    const row = (r: object) => from({ rows: [{ providerEventId: "g", ...r }] });
    assert.equal(gameName(row({ matchup: "A @ B" }), "g"), "A at B");
    assert.equal(gameName(row({ matchup: "B v A" }), "g"), "A at B");
    assert.equal(gameName(row({ team: "A", opponent: "B", side: "away" }), "g"), "A at B");
    const nested = from({
      homeTeam: "B",
      awayTeam: "A",
      other: { providerEventId: "z", marketId: "0x1", outcomeIndex: 0 },
    });
    assert.equal(marketName(nested, "0x1"), null);
  });
});
