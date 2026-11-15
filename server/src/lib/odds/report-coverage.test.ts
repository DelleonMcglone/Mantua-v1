import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { coverageBySeason, type CoverageInput } from "./report-coverage.ts";

const H = 3_600_000;
const K = Date.parse("2023-09-10T17:00:00Z");
const g = (
  id: string,
  season: number,
  type: "REG" | "POST",
  home: number | null,
  away: number | null,
) => ({
  gameId: id,
  season,
  seasonType: type,
  kickoffMs: K,
  homeScore: home,
  awayScore: away,
});
const c = (
  gameId: string,
  hoursBefore: number,
  homeProb: number,
  bookCount: number,
  flags: string[] = [],
) => ({
  gameId,
  asOfMs: K - hoursBefore * H,
  kickoffMs: K,
  homeProb,
  bookCount,
  flags,
});

const input: CoverageInput = {
  games: [
    g("a", 2023, "REG", 24, 20),
    g("b", 2023, "REG", 10, 10),
    g("c", 2023, "REG", null, null),
    g("d", 2023, "POST", 3, 30),
    g("e", 2024, "REG", 0, 7),
  ],
  mapping: [
    { gameId: "a", status: "matched", season: 2023 },
    { gameId: "b", status: "matched", season: 2023 },
    { gameId: "d", status: "matched", season: 2023 },
    { gameId: null, status: "unmatched", season: 2023 },
    { gameId: null, status: "ambiguous", season: 2023 },
  ],
  consensus: [
    c("a", 24, 0.6, 5),
    c("a", 1, 0.7, 8, ["book_gap_large"]),
    c("a", -1, 0.9, 8),
    c("b", 1, 0.5, 1, ["single_book"]),
    c("d", 30, 0.2, 6),
  ],
};

void describe("coverageBySeason (Task 001)", () => {
  const [s2023, s2024] = coverageBySeason(input);
  void it("counts games, matched games and closing lines per season, regular season separately", () => {
    assert.equal(s2023.season, 2023);
    assert.equal(s2023.games, 4);
    assert.equal(s2023.regularSeasonGames, 3);
    assert.equal(s2023.matchedGames, 3);
    assert.equal(s2023.withClosingLine, 3);
    assert.equal(s2023.regularSeasonWithClosingLine, 2);
    assert.ok(Math.abs(s2023.pctRegularSeasonMatched - 2 / 3) < 1e-9);
    assert.ok(Math.abs(s2023.pctRegularSeasonClosing - 2 / 3) < 1e-9);
    assert.equal(s2024.games, 1);
    assert.equal(s2024.matchedGames, 0);
    assert.equal(s2024.withClosingLine, 0);
  });
  void it("average books at the close uses the closing row only", () => {
    assert.ok(s2023);
    assert.ok(Math.abs(s2023.avgBooksAtClose - (8 + 1 + 6) / 3) < 1e-9);
  });
  void it("flags are tallied from the closing rows, plus the game-level flags", () => {
    assert.ok(s2023);
    assert.deepEqual(s2023.flagCounts, {
      book_gap_large: 1,
      single_book: 1,
      closing_line_stale: 1,
      missing_closing_line: 1,
    });
    assert.deepEqual(s2023.gamesMissingClosing, ["c"]);
  });
  void it("the market-only baseline scores the closing consensus against finals, ties excluded and counted", () => {
    assert.ok(s2023);
    assert.equal(s2023.baseline.scored, 2); // a (home won) and d (away won); b tied; c not final
    assert.equal(s2023.baseline.ties, 1);
    const expected = ((0.7 - 1) ** 2 + (0.2 - 0) ** 2) / 2;
    assert.ok(Math.abs((s2023.baseline.brier ?? 0) - expected) < 1e-9);
    assert.ok((s2023.baseline.logLoss ?? 0) > 0);
  });
  void it("unmatched and ambiguous provider events are reported, not hidden", () => {
    assert.ok(s2023);
    assert.equal(s2023.unmatchedEvents, 1);
    assert.equal(s2023.ambiguousEvents, 1);
  });
});
