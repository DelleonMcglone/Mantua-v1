import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectIntent, extractLeague, extractTeamHint, leagueNav } from "./chat-intent.ts";

/**
 * The chat intents after the scope cut (no swap / liquidity / bridge /
 * token analytics; NFL only). Each case is a phrase the dock must route
 * the same way the surface it names does.
 */
void describe("chat-intent: the agent", () => {
  void it("routes agent management to the agent with the message", () => {
    for (const text of [
      "Show me my agent wallet",
      "create an agent",
      "manage my agent",
      "have my agent hedge my Chiefs position",
      "check my agent's balance",
    ]) {
      assert.deepEqual(detectIntent(text), { kind: "agent", message: text }, text);
    }
  });
  void it("does not treat a research mention of agents as the agent", () => {
    assert.notEqual(detectIntent("explain how AI agents work in sports betting")?.kind, "agent");
  });
});

void describe("chat-intent: discovery (T-019)", () => {
  void it("recognises the discovery phrasings with their filters", () => {
    assert.deepEqual(detectIntent("What can I trade right now?"), {
      kind: "discover",
      filters: { startsWithin: "now", status: "open" },
    });
    assert.deepEqual(detectIntent("Show me today's NFL markets"), {
      kind: "discover",
      filters: { league: "nfl", startsWithin: "today" },
    });
    assert.deepEqual(detectIntent("Find the most liquid NFL markets"), {
      kind: "discover",
      filters: { league: "nfl", sort: "liquidity" },
    });
  });
  void it("never routes research phrasing to discovery", () => {
    assert.equal(detectIntent("Analyze today's NFL games")?.kind, "analyze");
  });
});

void describe("chat-intent: opinion questions are research, not commands", () => {
  void it("answers 'which team should I bet on' instead of opening a market", () => {
    for (const q of [
      "based on your analysis, which team do you think I should bet on for for this game -- Bears vs Dolphins",
      "Should I bet on the Chiefs tonight?",
      "who would you bet on, Eagles or Cowboys",
      "do you think I should close my Bills position?",
      "is it worth a bet on the Jets",
    ]) {
      assert.deepEqual(detectIntent(q), { kind: "analyze", question: q }, q);
    }
  });
  void it("still treats a plain instruction as a position command", () => {
    assert.equal(detectIntent("bet on the Bears")?.kind, "position");
    assert.equal(detectIntent("place a $20 bet on the Dolphins")?.kind, "position");
    assert.equal(detectIntent("close my Bills position")?.kind, "position");
  });
});

void describe("chat-intent: positions (B8-003, T-017)", () => {
  void it("opens, closes and hedges with the league and team hint", () => {
    assert.deepEqual(detectIntent("bet on the Chiefs"), {
      kind: "position",
      action: "open",
      team: "chiefs",
    });
    assert.deepEqual(detectIntent("open a position on the Eagles"), {
      kind: "position",
      action: "open",
      team: "eagles",
    });
    // "in the <league>" ends the team; both the team and the league land.
    assert.deepEqual(detectIntent("open a position on the Eagles in the NFL"), {
      kind: "position",
      action: "open",
      sport: "nfl",
      team: "eagles",
    });
    assert.deepEqual(detectIntent("close my nfl position"), {
      kind: "position",
      action: "close",
      sport: "nfl",
    });
    assert.deepEqual(detectIntent("hedge my NFL exposure"), {
      kind: "position",
      action: "hedge",
      sport: "nfl",
    });
  });
  void it("extracts the team after on / for / against and rejects league words", () => {
    assert.equal(extractTeamHint("bet on the Bills tonight"), "bills");
    assert.equal(extractTeamHint("wager against Dallas"), "dallas");
    assert.equal(extractTeamHint("bet on the nfl"), null);
    assert.equal(extractTeamHint("bet on it"), null);
  });
});

void describe("chat-intent: league nav", () => {
  void it("opens the NFL page on a browse cue or the bare league", () => {
    for (const text of ["nfl", "NFL markets", "show nfl games", "go to the nfl slate"]) {
      assert.deepEqual(detectIntent(text), { kind: "market", sport: "nfl" }, text);
    }
  });
  void it("recognises every league and opens its page (D-183)", () => {
    assert.equal(extractLeague("show me the wnba games"), "wnba");
    assert.equal(extractLeague("nba markets"), "nba");
    assert.equal(extractLeague("NFL week 3"), "nfl");
    assert.equal(extractLeague("college football"), "ncaaf");
    // Both college basketball leagues, and every soccer competition, sit under one entry.
    assert.equal(extractLeague("women's college basketball games"), "ncaab");
    assert.equal(extractLeague("Champions League"), "soccer");
    assert.equal(extractLeague("the weather"), null);
    for (const [text, sport] of [
      ["show me nba games", "nba"],
      ["nhl markets", "nhl"],
      ["mlb", "mlb"],
    ] as const) {
      assert.deepEqual(detectIntent(text), { kind: "market", sport }, text);
    }
    // A league's name is never read as a team.
    assert.deepEqual(detectIntent("premier league games today"), {
      kind: "discover",
      filters: { league: "epl", startsWithin: "today" },
    });
    // A competition inside a sport's page is carried as the league.
    assert.deepEqual(detectIntent("open the premier league"), {
      kind: "market",
      sport: "soccer",
      league: "epl",
    });
    assert.deepEqual(detectIntent("bet on Arsenal in the champions league"), {
      kind: "position",
      action: "open",
      sport: "soccer",
      league: "ucl",
      team: "arsenal",
    });
    assert.deepEqual(leagueNav("ncaaw"), { sport: "ncaab", league: "ncaaw" });
    assert.deepEqual(leagueNav("nba"), { sport: "nba" });
    assert.equal(leagueNav("cricket"), null);
    assert.deepEqual(detectIntent("close my nba position"), {
      kind: "position",
      action: "close",
      sport: "nba",
    });
  });
  void it("hands NFL analysis to the analyst, not the league page", () => {
    assert.deepEqual(detectIntent("analyze the NFL matchup: Chiefs at Bills"), {
      kind: "analyze",
      question: "analyze the NFL matchup: Chiefs at Bills",
    });
  });
});

void describe("chat-intent: portfolio, home, research and the fallback", () => {
  void it("routes the portfolio and positions to the profile", () => {
    assert.deepEqual(detectIntent("Show me my portfolio"), { kind: "portfolio" });
    assert.deepEqual(detectIntent("my open positions"), { kind: "portfolio" });
  });
  void it("routes home", () => {
    assert.deepEqual(detectIntent("go home"), { kind: "home" });
  });
  void it("routes research openers to the analyst with the question", () => {
    assert.deepEqual(detectIntent("Explain the Chiefs injury situation"), {
      kind: "analyze",
      question: "Explain the Chiefs injury situation",
    });
    // A time cue plus "game(s)" is browsing, not research (T-019).
    assert.deepEqual(detectIntent("Which game looks closest today?"), {
      kind: "discover",
      filters: { startsWithin: "today" },
    });
  });
  void it("returns null for anything else so the caller falls back to the analyst", () => {
    assert.equal(detectIntent("hello there"), null);
  });
  void it("has no trading intents left", () => {
    for (const text of [
      "Swap 100 USDC for EURC",
      "Add liquidity to a USDC/EURC pool",
      "bridge 10 USDC to Base",
      "send 5 USDC to 0x1111111111111111111111111111111111111111",
      "Is EURC holding its peg?",
    ]) {
      const kind = detectIntent(text)?.kind ?? null;
      assert.ok(
        kind === null || kind === "analyze",
        `${text} → ${String(kind)} (expected no trading intent)`,
      );
    }
  });
});
