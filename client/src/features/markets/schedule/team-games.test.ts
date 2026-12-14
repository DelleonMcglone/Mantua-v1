import assert from "node:assert/strict";
import { test } from "node:test";

import { teamGamesPath, upcomingLine, type UpcomingGame } from "./team-games.ts";

const game = (over: Partial<UpcomingGame> = {}): UpcomingGame => ({
  providerEventId: "1",
  date: "2026-12-16T12:30:00.000Z",
  opponent: "New York Knicks",
  home: true,
  status: "scheduled",
  ...over,
});

test("the request carries the team's name, and its abbreviation when it has one", () => {
  assert.equal(
    teamGamesPath("ncaaf", "Texas A&M Aggies", "TA&M"),
    "/api/sports/team-games?league=ncaaf&team=Texas+A%26M+Aggies&abbr=TA%26M",
  );
  assert.equal(
    teamGamesPath("epl", "Arsenal", ""),
    "/api/sports/team-games?league=epl&team=Arsenal",
  );
});

test("a game to come says the side, the opponent, the day and the time", () => {
  assert.match(upcomingLine(game(), "en-US"), /^vs New York Knicks, Dec 16, \d{1,2}:\d{2}\s[AP]M$/);
  assert.match(upcomingLine(game({ home: false }), "en-US"), /^at New York Knicks, Dec 16, /);
});

test("a game in play or postponed says so instead of a time", () => {
  assert.equal(
    upcomingLine(game({ status: "in_progress" })),
    "vs New York Knicks, being played now",
  );
  assert.equal(
    upcomingLine(game({ status: "postponed", home: false })),
    "at New York Knicks, postponed",
  );
});

test("a game with a day and no time says so, on the feed's day", () => {
  // Midnight Eastern: late on Feb 19 for a reader on the Pacific coast.
  const tbd = game({ date: "2027-02-20T05:00:00.000Z", timeTbd: true });
  assert.equal(upcomingLine(tbd, "en-US"), "vs New York Knicks, Feb 20, time to be announced");
});

test("a ranked opponent is named with its ranking, and an unranked one without", () => {
  assert.match(
    upcomingLine(game({ opponent: "Duke Blue Devils", opponentRank: 6 }), "en-US"),
    /^vs No\. 6 Duke Blue Devils, Dec 16, /,
  );
  assert.equal(
    upcomingLine(game({ opponentRank: 21, home: false, status: "in_progress" })),
    "at No. 21 New York Knicks, being played now",
  );
  assert.doesNotMatch(upcomingLine(game(), "en-US"), /No\./);
});

test("a coming game with a national listing ends with it, and one without does not", () => {
  assert.match(upcomingLine(game({ shownOn: "ESPN, ABC" }), "en-US"), /, on ESPN, ABC$/);
  assert.equal(
    upcomingLine(game({ shownOn: "TNT", status: "in_progress" })),
    "vs New York Knicks, being played now, on TNT",
  );
  assert.equal(
    upcomingLine(
      game({ date: "2027-02-20T05:00:00.000Z", timeTbd: true, shownOn: "FOX" }),
      "en-US",
    ),
    "vs New York Knicks, Feb 20, time to be announced, on FOX",
  );
  assert.doesNotMatch(upcomingLine(game(), "en-US"), /, on /);
});

test("a coming game at a neutral site says so, before any listing", () => {
  assert.match(upcomingLine(game({ neutralSite: true }), "en-US"), /, neutral site$/);
  assert.match(
    upcomingLine(game({ neutralSite: true, shownOn: "ESPN+" }), "en-US"),
    /, neutral site, on ESPN\+$/,
  );
  assert.equal(
    upcomingLine(game({ neutralSite: true, status: "postponed" })),
    "vs New York Knicks, postponed",
  );
  assert.doesNotMatch(upcomingLine(game({ neutralSite: false }), "en-US"), /neutral/);
});

test("a neutral-site game names where it is played when that is known", () => {
  assert.match(
    upcomingLine(game({ neutralSite: true, venue: "PSD Bank Dome", shownOn: "ESPN+" }), "en-US"),
    /, neutral site at PSD Bank Dome, on ESPN\+$/,
  );
  assert.doesNotMatch(upcomingLine(game({ venue: "TD Garden" }), "en-US"), /TD Garden/);
});

test("a game whose start moved says so after its time, before the place and the listing", () => {
  assert.match(
    upcomingLine(game({ timeChanged: true, neutralSite: true, shownOn: "ESPN+" }), "en-US"),
    /, time changed, neutral site, on ESPN\+$/,
  );
  assert.match(
    upcomingLine(game({ timeChanged: true }), "en-US"),
    /\d, time changed$|[AP]M, time changed$/,
  );
  assert.doesNotMatch(upcomingLine(game({}), "en-US"), /changed/);
  assert.doesNotMatch(upcomingLine(game({ timeChanged: true, status: "postponed" })), /changed/);
});

test("a game being played says where it stands when known", () => {
  assert.equal(
    upcomingLine(game({ status: "in_progress", liveDetail: "End of 2nd" }), "en-US").replace(
      /^(vs|at) [^,]+/,
      "",
    ),
    ", being played now (End of 2nd)",
  );
  assert.match(
    upcomingLine(game({ status: "in_progress", liveDetail: "End of 2nd", shownOn: "ESPN" })),
    /, being played now \(End of 2nd\), on ESPN$/,
  );
  assert.doesNotMatch(upcomingLine(game({ status: "in_progress" })), /\(/);
});

test("a live game's short code reads in plain words on a team's line", () => {
  assert.match(
    upcomingLine(game({ status: "in_progress", liveDetail: "HT" })),
    /, being played now \(Half time\)$/,
  );
});
