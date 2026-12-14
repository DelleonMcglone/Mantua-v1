import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { easternDayStart, featuredForChat } from "./chat-featured.ts";
import type { FeaturedMatchup } from "./featured.ts";

/** P88: the home chat reads the same Featured Matchup the card shows. */

const pick: FeaturedMatchup = {
  league: "nba",
  displayName: "NBA",
  marketsEnabled: false,
  providerEventId: "401",
  startsAt: "2027-01-16T02:00:00.000Z",
  status: "scheduled",
  home: { name: "Denver Nuggets", abbreviation: "DEN", logo: null, record: "21-5" },
  away: { name: "Miami Heat", abbreviation: "MIA", logo: null },
  broadcast: "ESPN",
  group: "Northwest",
  reasons: ["primetime", "same_group"],
};

void describe("featuredForChat", () => {
  void it("gives the game, its Eastern start, the reasons in words and no price", () => {
    const out = featuredForChat(pick);
    assert.ok(out.featured);
    assert.equal(out.featured.league, "NBA");
    assert.equal(out.featured.startEastern, "Fri 2027-01-15 21:00 EST");
    assert.deepEqual(out.featured.home, { team: "Denver Nuggets", record: "21-5" });
    assert.deepEqual(out.featured.away, { team: "Miami Heat" });
    assert.equal(out.featured.shownOn, "ESPN");
    assert.deepEqual(out.featured.why, ["primetime on national TV", "both teams in the Northwest"]);
    assert.equal(out.featured.hasMarket, false);
    assert.doesNotMatch(JSON.stringify(out), /probab|odds|price|bps/i);
  });
  void it("says when there is nothing to feature", () => {
    const out = featuredForChat(null);
    assert.equal(out.featured, null);
    assert.match(out.note ?? "", /No game left to feature/);
  });
});

void describe("easternDayStart", () => {
  void it("is midnight Eastern for the day the moment is in", () => {
    // 2027-01-16 03:30 UTC is 10:30 PM Eastern on Jan 15.
    const now = Date.UTC(2027, 0, 16, 3, 30, 12);
    assert.equal(new Date(easternDayStart(now)).toISOString(), "2027-01-15T05:00:00.000Z");
  });
});
