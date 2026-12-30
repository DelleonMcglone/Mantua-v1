/** The home chat's result cards: what each tool's card holds, and what it never does. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DASH, MAX_FACT_ROWS, type FactCard } from "./fact-card.ts";
import { FACTS } from "./fact-fixtures.ts";
import { factCardFor } from "./fact-tables.ts";

type Tool = keyof typeof FACTS;
const TOOLS = Object.keys(FACTS) as Tool[];

function cardOf(tool: string, data: unknown, charted = false): FactCard {
  const c = factCardFor(tool, data, { charted });
  assert.ok(c !== null && c !== "covered", `${tool} has a card`);
  return c;
}
/** Everything a reader sees, one line per row. */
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
const has = (tool: Tool, ...parts: string[]): void => {
  const s = seen(cardOf(tool, FACTS[tool]));
  for (const p of parts) assert.ok(s.includes(p), `${tool} shows "${p}" in:\n${s}`);
};

void describe("every tool's card", () => {
  for (const tool of TOOLS) {
    void it(`${tool}: no ids, raw data, model instructions or em dashes`, () => {
      const c = cardOf(tool, FACTS[tool]);
      const s = seen(c);
      assert.doesNotMatch(
        s,
        /sr:match|0xfeed|evt-row|nfl:|\{|undefined|null|NaN|bps|Never|Quote|Ask the user|Pass the|Tell the user|—|edge/,
      );
      for (const t of c.tables)
        for (const r of t.rows) assert.equal(r.length, t.columns.length, t.heading);
    });
    void it(`${tool}: a damaged result never throws`, () => {
      const junk = [null, undefined, 3, "x", [], {}, { status: "ok" }];
      const keys = Object.keys(FACTS[tool]);
      const damaged = keys.flatMap((k) =>
        [null, 7, "x", [], {}, [null], [{}]].map((v) => ({ ...FACTS[tool], [k]: v })),
      );
      for (const d of [...junk, ...damaged]) {
        const c = factCardFor(tool, d, { charted: false });
        if (c === null || c === "covered") continue;
        assert.doesNotMatch(seen(c), /undefined|NaN|\[object/);
        assert.ok(
          c.pairs.length + c.facts.length + c.tables.length + c.notes.length > 0,
          "a card is never empty",
        );
      }
      for (const d of junk) assert.equal(factCardFor(tool, d, { charted: false }), null);
    });
  }
  void it("reads no tool it does not know", () => {
    assert.equal(factCardFor("get_secrets", { status: "ok" }, { charted: false }), null);
  });
});

void describe("schedules and games", () => {
  void it("names the source of each probability on the slate", () => {
    has(
      "get_sports_slate",
      "Thu, Dec 10, 8:15 PM | Mesa Foxes | Harbor Gulls | Scheduled",
      "Opening line: home 61.2%",
      "Mantua market price: home 55.0%, away 45.0%",
      "NFL data is delayed: as of Thu, Dec 10, 12:00 PM ET.",
    );
  });
  void it("shows the NFL's and another league's games in Eastern time", () => {
    has("get_nfl_schedule", "Thu, Dec 10, 8:15 PM", "Games from Dec 10, 2026 to Dec 16, 2026.");
    has(
      "get_league_schedule",
      "Sat, Dec 12, time not announced | North Bay | #4 Cedar State",
      "home 61.5%, away 38.5% (Book One)",
      "neutral site: Dome One; on Channel 9",
      "vig removed",
      "More games match than are shown.",
    );
  });
  void it("cuts a long schedule around the next game and counts the rest", () => {
    const base = FACTS.get_nfl_schedule.games[0];
    const games = Array.from({ length: 100 }, (_, i) => ({
      ...base,
      home: `Team ${String(i)}`,
      status: i < 60 ? "final" : "scheduled",
      ...(i < 60 ? { awayScore: 1, homeScore: 2 } : {}),
    }));
    const [t] = cardOf("get_nfl_schedule", { games }).tables;
    assert.equal(t.rows.length, MAX_FACT_ROWS);
    assert.equal(t.more, 60);
    assert.equal(t.rows[0][2], "Team 55");
    assert.equal(t.rows[0].at(-1), "1–2");
  });
  void it("says that no game matches", () => {
    assert.deepEqual(cardOf("get_nfl_schedule", { games: [] }).facts, [
      "No games match these dates.",
    ]);
    assert.match(seen(cardOf("get_featured_matchup", { featured: null })), /no game left/);
    assert.match(seen(cardOf("get_today_across_leagues", { leagues: [] })), /No league/);
  });
  void it("shows the featured game, the day, one game and the results", () => {
    has("get_featured_matchup", "Mesa Foxes at Harbor Gulls", "Harbor Gulls record: 10-3");
    has("get_today_across_leagues", "NBA | 6 | 2 | 1 | Thu, Dec 10, 10:00 PM ET | No");
    has("get_game", "Score (away–home): 17–24", "Harbor Gulls | Open | 61.0%");
    has("get_recent_games", "Dec 6, 2026 | vs Mesa Foxes | Won | 24–17 | Regular");
  });
});

void describe("teams", () => {
  void it("shows standings with the columns the league has", () => {
    has("get_league_standings", "River Hawks | 1 | 18 | 5", "Other tables: West.");
    const [t] = cardOf("get_league_standings", FACTS.get_league_standings).tables;
    assert.equal(
      t.columns.some((c) => c.label === "Overtime losses"),
      false,
    );
    has("get_standings", "NFL 2026 regular", "Harbor Gulls | 10-3 | 1 | 2 | 341 | 262 | W3");
    const pick = { ...FACTS.get_league_standings, groups: [] };
    assert.match(seen(cardOf("get_league_standings", pick)), /Other tables: East, West\./);
  });
  void it("says when a record is counted from results", () => {
    has("get_team_stats", "Record: 10-3", "Avg points for | 26.23", "+79 points");
    const derived = {
      status: "ok",
      team: { name: "Harbor Gulls" },
      derivedRecord: { wins: 2, losses: 1, ties: 1 },
    };
    const s = seen(cardOf("get_team_stats", derived));
    assert.match(s, /Record: 2-1-1/);
    assert.match(s, /Counted from this season's finished/);
  });
  void it("never reads an empty injury feed as good health", () => {
    has("get_player_injury_status", "Sam Vale | QB | Questionable | ankle | Dec 9, 2026");
    has("get_league_injuries", "Jo Reed | F | Day to day | Knee | Dec 9, 2026");
    const empty = { status: "ok", team: { name: "Harbor Gulls" }, openInjuries: [] };
    assert.match(seen(cardOf("get_player_injury_status", empty)), /No open injury reports/);
    assert.match(
      seen(
        cardOf("get_player_injury_status", {
          ...empty,
          note: "The feed is empty: this is not evidence of health.",
        }),
      ),
      /does not mean that nobody is hurt/,
    );
  });
  void it("shows the meetings between two teams", () => {
    has(
      "get_head_to_head",
      "Meetings won since 1999: Harbor Gulls 12, Mesa Foxes 9, 1 tied",
      "Dec 6, 2026 | Mesa Foxes | Harbor Gulls | 17–24",
      "Nov 2, 2025 | Mesa Foxes | 20 | 27",
    );
  });
});

void describe("a live game", () => {
  void it("shows the state alone, and only what the chart leaves out beside it", () => {
    has("get_live_game_state", "Score (away–home): 10–14", "Period: Q3", "Ball: HAR");
    const beside = cardOf("get_live_game_state", FACTS.get_live_game_state, true);
    assert.equal(beside.pairs.length, 0);
    assert.deepEqual(beside.tables[0].rows, [["Penalties–yards", "6-45", "6-45"]]);
    const bare = { ...FACTS.get_live_game_state, teamTotals: null };
    assert.equal(factCardFor("get_live_game_state", bare, { charted: true }), "covered");
  });
  void it("shows plays as text, and how many more are stored", () => {
    has("get_play_by_play", "Turnover | Pass intercepted at the 30", "<b>to</b>");
    const plays = cardOf("get_play_by_play", FACTS.get_play_by_play).tables.find((t) =>
      t.heading.startsWith("Plays"),
    );
    assert.equal(plays?.more, 87);
  });
  void it("shows each weather status in words", () => {
    has("get_stadium_weather", "41°F", "Date: Dec 13, 2026", "National Weather Service");
    const none = {
      ...FACTS.get_stadium_weather,
      status: "not_available",
      text: "That day is over.",
    };
    assert.match(seen(cardOf("get_stadium_weather", none)), /That day is over\./);
  });
});

void describe("the analysis reads", () => {
  void it("puts two seasons side by side", () => {
    has("mantua_season_analysis", "Record | 10-3 | 9-4", "10 won, 7.4 expected", "HAR | 2 | 10-3");
  });
  void it("shows what each platform costs, and where there is no market", () => {
    has("mantua_compare_platforms", "Mantua | 61.0% | market price | 60.5% / 61.5%", "$100.00");
    has("mantua_compare_platforms", "Kalshi | No market found", DASH);
  });
  void it("shows both numbers of a gap with the price's source", () => {
    has(
      "mantua_probability_gaps",
      "64.8% | 61.0% | Sportsbook line, vig removed | +3.8 | Medium",
      "9 games checked, 1 without a price.",
    );
  });
  void it("leaves the forecast record to its chart, and shows it when no chart is drawn", () => {
    const bin = (fromBps: number, count: number, hitRateBps: number) => ({
      fromBps,
      toBps: fromBps + 1000,
      count,
      meanPredictedBps: fromBps + 450,
      hitRateBps,
      enough: count >= 30,
    });
    const data = {
      status: "ok",
      league: "nfl",
      modelVersion: null,
      period: null,
      sample: { games: 36, matched: 36, pending: 0, minPerBand: 30, minToCompare: 100 },
      scores: {
        n: 36,
        mantuaBrier: 0.198,
        referenceBrier: 0.178,
        difference: { value: 0.02, lo: -0.01, hi: 0.05 },
        label: "too few to judge",
      },
      bins: [bin(6000, 31, 6129), bin(7000, 5, 8000)],
      modelVersions: [],
      note: "x",
    };
    const tool = "mantua_forecast_calibration";
    assert.equal(factCardFor(tool, data, { charted: true }), "covered");
    const s = seen(cardOf(tool, data));
    assert.match(s, /60–70% \| 31 \| 64\.5% \| 61\.3%/);
    assert.match(s, /70–80% \| 5 \| .*Too few to read/);
    assert.match(s, /Mantua 0\.198, reference price 0\.178/);
  });
  void it("says a league without a model has no estimate", () => {
    has(
      "mantua_analyze_market",
      "Sportsbook line, vig removed: 58.1%, Book One",
      "No market is open",
      "no Mantua estimate",
    );
  });
});

void describe("a result that found nothing", () => {
  void it("offers the names it could mean", () => {
    const s = seen(
      cardOf("get_game", {
        status: "ambiguous",
        didYouMean: [
          { name: "Harbor Gulls", league: "nfl" },
          { name: "Sam Vale", team: "Foxes" },
        ],
      }),
    );
    assert.match(s, /Did you mean: Harbor Gulls \(NFL\), Sam Vale \(Foxes\)\?/);
  });
  void it("names the nearest game, and drops wording for the model", () => {
    const s = seen(
      cardOf("get_game", {
        status: "not_found",
        note: "No game that day. Never guess a date, and do not say the team is off.",
        nearestGame: FACTS.get_recent_games.games[0],
      }),
    );
    assert.match(s, /No game that day\./);
    assert.match(
      s,
      /Nearest game: Mesa Foxes at Harbor Gulls, Sun, Dec 6, 1:00 PM ET, Final 17–24/,
    );
    assert.doesNotMatch(s, /Never|do not/);
  });
  void it("has a sentence for every status, for every tool", () => {
    for (const tool of [
      ...TOOLS.filter((t) => t !== "get_stadium_weather"),
      "mantua_slate_intelligence",
      "mantua_prediction_market_prices",
      "mantua_research_further",
      "mantua_forecast_calibration",
    ])
      for (const status of ["not_found", "ambiguous", "unavailable", "unknown_league", "odd"]) {
        const c = cardOf(tool, { status, reason: "table x_y is not ingested" });
        assert.equal(c.facts.length, 1);
        assert.doesNotMatch(c.facts[0], /x_y|ingest/);
      }
  });
  void it("words a refused league", () => {
    const c = cardOf("get_league_schedule", {
      error: "No conference by that name.",
      conferences: ["East Ten", "West Ten"],
    });
    assert.deepEqual(c.facts, ["No conference by that name."]);
    assert.deepEqual(c.notes, ["Conferences: East Ten, West Ten."]);
  });
});
