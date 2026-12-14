import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FactsGame } from "./game-facts.ts";
import { buildTeamGames, findTeam, TEAM_RESULTS, TEAM_UPCOMING } from "./team-games.ts";

const NOW = Date.UTC(2026, 11, 14, 18);
const DAY = 86_400_000;
const BOS = { key: "nba:BOS", name: "Boston Celtics", abbreviation: "BOS" };

function game(over: Partial<FactsGame> & { id: string; at: number }): FactsGame {
  return {
    providerEventId: over.id,
    startsAt: over.at,
    status: "final",
    homeTeamKey: "nba:BOS",
    awayTeamKey: "nba:NY",
    homeTeam: "Boston Celtics",
    awayTeam: "New York Knicks",
    homeAbbreviation: "BOS",
    awayAbbreviation: "NY",
    homeScore: 110,
    awayScore: 99,
    venueName: null,
    neutralSite: null,
    ...over,
  };
}

describe("findTeam", () => {
  const teams = [
    BOS,
    { key: "nba:NY", name: "New York Knicks", abbreviation: "NY" },
    { key: "ncaam:1", name: "Miami Hurricanes", abbreviation: "MIA" },
    { key: "ncaam:2", name: "Miami (OH) RedHawks", abbreviation: "MIA" },
  ];
  it("matches the full name, whatever its case", () => {
    assert.equal(findTeam(teams, { name: " boston celtics ", abbreviation: null })?.key, "nba:BOS");
  });
  it("falls back to an abbreviation only one team has", () => {
    assert.equal(findTeam(teams, { name: "NY Knicks", abbreviation: "ny" })?.key, "nba:NY");
  });
  it("matches nothing on an abbreviation two teams share", () => {
    assert.equal(findTeam(teams, { name: "Miami", abbreviation: "MIA" }), null);
  });
  it("matches nothing when neither is known", () => {
    assert.equal(findTeam(teams, { name: "Nobody", abbreviation: null }), null);
  });
});

describe("buildTeamGames", () => {
  it("lists the latest results first, from the team's side", () => {
    const games = [
      game({ id: "a", at: NOW - 3 * DAY }),
      game({
        id: "b",
        at: NOW - DAY,
        homeTeamKey: "nba:NY",
        awayTeamKey: "nba:BOS",
        homeTeam: "New York Knicks",
        awayTeam: "Boston Celtics",
        homeAbbreviation: "NY",
        awayAbbreviation: "BOS",
        homeScore: 120,
        awayScore: 101,
      }),
      game({ id: "other", at: NOW - DAY, homeTeamKey: "nba:LAL", awayTeamKey: "nba:NY" }),
    ];
    const out = buildTeamGames("nba", BOS, games, NOW);
    assert.deepEqual(
      out.results.map((r) => [r.outcome, r.teamScore, r.opponentScore, r.home, r.opponent]),
      [
        ["L", 101, 120, false, "NY"],
        ["W", 110, 99, true, "NY"],
      ],
    );
    assert.deepEqual(
      out.results.map((r) => r.providerEventId),
      ["b", "a"],
    );
    assert.equal(out.team, "Boston Celtics");
    assert.deepEqual(out.upcoming, []);
  });

  it("keeps at most five results and five upcoming games", () => {
    const games = [
      ...Array.from({ length: 8 }, (_, i) =>
        game({ id: `f${String(i)}`, at: NOW - (i + 1) * DAY }),
      ),
      ...Array.from({ length: 8 }, (_, i) =>
        game({
          id: `s${String(i)}`,
          at: NOW + (i + 1) * DAY,
          status: "scheduled",
          homeScore: null,
          awayScore: null,
        }),
      ),
    ];
    const out = buildTeamGames("nba", BOS, games, NOW);
    assert.equal(out.results.length, TEAM_RESULTS);
    assert.equal(out.upcoming.length, TEAM_UPCOMING);
    assert.equal(out.upcoming[0]?.providerEventId, "s0");
    assert.equal(out.upcoming[0]?.opponent, "New York Knicks");
    assert.equal(out.upcoming[0]?.home, true);
  });

  it("puts a game in play first and leaves out games the feed never closed", () => {
    const blank = { homeScore: null, awayScore: null };
    const games = [
      game({ id: "live", at: NOW - 2 * 60 * 60_000, status: "in_progress" }),
      game({ id: "stuck", at: NOW - 3 * DAY, status: "scheduled", ...blank }),
      game({ id: "off", at: NOW - DAY, status: "postponed", ...blank }),
      game({ id: "later-off", at: NOW + 2 * DAY, status: "postponed", ...blank }),
      game({ id: "gone", at: NOW + DAY, status: "cancelled", ...blank }),
      game({ id: "next", at: NOW + DAY, status: "scheduled", ...blank }),
      game({ id: "noscore", at: NOW - DAY, ...blank }),
    ];
    const out = buildTeamGames("nba", BOS, games, NOW);
    assert.deepEqual(
      out.upcoming.map((u) => [u.providerEventId, u.status]),
      [
        ["live", "in_progress"],
        ["next", "scheduled"],
        ["later-off", "postponed"],
      ],
    );
    assert.deepEqual(out.results, []);
  });

  it("carries no price, forecast or probability", () => {
    const out = buildTeamGames("nba", BOS, [game({ id: "a", at: NOW - DAY })], NOW);
    assert.doesNotMatch(JSON.stringify(out), /prob|odds|price|forecast|pick/i);
  });

  it("marks a next game whose time is not announced", () => {
    const blank = { homeScore: null, awayScore: null, status: "scheduled" };
    const games = [
      game({ id: "tbd", at: NOW + DAY, timeTbd: true, ...blank }),
      game({ id: "set", at: NOW + 2 * DAY, timeTbd: false, ...blank }),
    ];
    const out = buildTeamGames("nba", BOS, games, NOW);
    assert.equal(out.upcoming[0]?.timeTbd, true);
    assert.equal("timeTbd" in (out.upcoming[1] ?? {}), false);
  });
});

describe("a ranked opponent", () => {
  it("is the other side's ranking, only when it is a real one", () => {
    const next = (over: Partial<FactsGame>) => {
      const [first] = buildTeamGames(
        "ncaam",
        BOS,
        [game({ id: "n", at: NOW + DAY, status: "scheduled", ...over })],
        NOW,
      ).upcoming;
      assert.ok(first);
      return first;
    };
    // The team is at home: the opponent is the away side.
    assert.equal(next({ homeRank: 3, awayRank: 6 }).opponentRank, 6);
    assert.equal(
      next({ homeTeamKey: "nba:NY", awayTeamKey: "nba:BOS", homeRank: 3, awayRank: 6 })
        .opponentRank,
      3,
    );
    for (const none of [null, 0, 26, 99, 2.5]) {
      assert.equal("opponentRank" in next({ awayRank: none }), false, String(none));
    }
    assert.equal("opponentRank" in next({}), false);
  });
});

describe("where a coming game is shown", () => {
  it("is the stored listing, for a game that is still to be played or on now", () => {
    const next = (over: Partial<FactsGame>) => {
      const [first] = buildTeamGames(
        "nba",
        BOS,
        [game({ id: "n", at: NOW + DAY, status: "scheduled", ...over })],
        NOW,
      ).upcoming;
      assert.ok(first);
      return first;
    };
    assert.equal(next({ broadcast: "  ESPN, ABC" }).shownOn, "ESPN, ABC");
    assert.equal(next({ broadcast: "TNT", status: "in_progress" }).shownOn, "TNT");
    assert.equal("shownOn" in next({ broadcast: "TNT", status: "postponed" }), false);
    assert.equal("shownOn" in next({ broadcast: null }), false);
    assert.equal("shownOn" in next({}), false);
  });
});

describe("a coming game at a neutral site", () => {
  it("says so, and a game at one side's own ground does not", () => {
    const next = (over: Partial<FactsGame>) => {
      const [first] = buildTeamGames(
        "nhl",
        BOS,
        [game({ id: "n", at: NOW + DAY, status: "scheduled", ...over })],
        NOW,
      ).upcoming;
      assert.ok(first);
      return first;
    };
    assert.equal(next({ neutralSite: true }).neutralSite, true);
    assert.equal("neutralSite" in next({ neutralSite: false }), false);
    assert.equal("neutralSite" in next({ neutralSite: null }), false);
  });
});

describe("where a neutral-site game is played", () => {
  it("is named for a neutral-site game only", () => {
    const next = (over: Partial<FactsGame>) => {
      const [first] = buildTeamGames(
        "nhl",
        BOS,
        [game({ id: "n", at: NOW + DAY, status: "scheduled", ...over })],
        NOW,
      ).upcoming;
      assert.ok(first);
      return first;
    };
    assert.equal(next({ neutralSite: true, venueName: "PSD Bank Dome" }).venue, "PSD Bank Dome");
    assert.equal("venue" in next({ neutralSite: true, venueName: null }), false);
    assert.equal("venue" in next({ neutralSite: false, venueName: "TD Garden" }), false);
  });
});

describe("a coming game whose start moved", () => {
  it("says its time changed, by the games page's rule", () => {
    const at = NOW + DAY;
    const change = (id: string, old: number) => ({
      providerEventId: id,
      kind: "rescheduled",
      oldStartsAt: new Date(old),
      newStartsAt: new Date(at),
      detectedAt: new Date(NOW - DAY),
    });
    const { upcoming } = buildTeamGames(
      "nhl",
      BOS,
      [
        game({ id: "moved", at, status: "scheduled" }),
        game({ id: "same", at: at + DAY, status: "scheduled" }),
        game({ id: "back", at: at + 2 * DAY, status: "scheduled" }),
      ],
      NOW,
      undefined,
      // "back" moved and then moved back: no note, as on the games page.
      [change("moved", at - 2 * DAY), change("back", at + 2 * DAY)],
    );
    assert.equal(upcoming[0]?.timeChanged, true);
    for (const g of upcoming.slice(1)) assert.equal("timeChanged" in g, false);
  });
});

describe("a team's game being played", () => {
  it("says where it stands, and a game not in play does not", () => {
    const next = (over: Partial<FactsGame>) => {
      const [first] = buildTeamGames(
        "nhl",
        BOS,
        [game({ id: "n", at: NOW - 3600_000, status: "in_progress", ...over })],
        NOW,
      ).upcoming;
      assert.ok(first);
      return first;
    };
    assert.equal(next({ liveDetail: "End of 2nd" }).liveDetail, "End of 2nd");
    assert.equal("liveDetail" in next({ liveDetail: null }), false);
    assert.equal("liveDetail" in next({}), false);
    const later = buildTeamGames(
      "nhl",
      BOS,
      [game({ id: "s", at: NOW + DAY, status: "scheduled", liveDetail: "stale" })],
      NOW,
    ).upcoming;
    assert.equal("liveDetail" in (later[0] ?? {}), false);
  });
});
