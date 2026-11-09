import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { EventRow } from "./agent-sports-tools.ts";
import { buildKalshiGames } from "./kalshi.ts";
import { KALSHI_MARKETS } from "./kalshi.test.ts";
import { parseGammaEvent } from "./polymarket.ts";
import { GAMMA_EVENT } from "./polymarket.test.ts";
import {
  canonicalAbbr,
  clearVenueCache,
  matchVenueGame,
  matchVenues,
  nicknameOf,
  predictionMarketRowFor,
  readVenues,
  readVenuesCached,
  venueQuoteFor,
  type VenueGame,
} from "./prediction-markets.ts";

const NOW = Date.parse("2026-11-08T15:00:00Z");

const event = (over: Partial<EventRow>): EventRow => ({
  id: "e",
  leagueId: "l",
  providerEventId: "401",
  homeTeam: "Los Angeles Chargers",
  awayTeam: "Houston Texans",
  homeTeamKey: "nfl:LAC",
  awayTeamKey: "nfl:HOU",
  homeTeamId: null,
  awayTeamId: null,
  startsAt: new Date("2026-11-08T21:05:00Z"),
  status: "scheduled",
  homeScore: null,
  awayScore: null,
  homeWinProbabilityBps: 3310,
  ...over,
});

const poly = parseGammaEvent(GAMMA_EVENT) as VenueGame;
const kalshi = buildKalshiGames(KALSHI_MARKETS)[0];
const bears = event({
  providerEventId: "402",
  homeTeam: "Chicago Bears",
  awayTeam: "Tampa Bay Buccaneers",
  homeTeamKey: "nfl:CHI",
  awayTeamKey: "nfl:TB",
  startsAt: new Date("2026-11-09T01:20:00Z"),
  homeWinProbabilityBps: 7000,
});

describe("matching venue games to Mantua events (Task 111 / 112)", () => {
  it("Polymarket matches by nickname on both sides and kickoff within tolerance", () => {
    assert.equal(nicknameOf("San Francisco 49ers"), "49ers");
    assert.equal(matchVenueGame(event({}), [poly])?.id, poly.id);
    assert.equal(
      matchVenueGame(event({ homeTeam: "Houston Texans", awayTeam: "Los Angeles Chargers" }), [
        poly,
      ]),
      null,
      "same teams, other venue",
    );
    assert.equal(
      matchVenueGame(event({ startsAt: new Date("2026-11-15T21:05:00Z") }), [poly]),
      null,
      "same teams a week later",
    );
  });

  it("Kalshi matches by abbreviation on both sides and the Eastern date, with franchise aliases", () => {
    assert.equal(canonicalAbbr("LAR"), "LA");
    assert.equal(canonicalAbbr("JAX"), "JAC");
    assert.equal(canonicalAbbr("WSH"), "WAS");
    // 01:20 UTC on the 9th is the evening of the 8th in the East.
    assert.equal(matchVenueGame(bears, [kalshi])?.id, kalshi.id);
    assert.equal(
      matchVenueGame({ ...bears, startsAt: new Date("2026-11-09T18:00:00Z") }, [kalshi]),
      null,
      "next Eastern day",
    );
    assert.equal(
      matchVenueGame({ ...bears, homeTeamKey: null }, [kalshi]),
      null,
      "no key, no guess",
    );
  });

  it("quotes the SAME team as the row and both venues at once", () => {
    assert.equal(venueQuoteFor(poly, "home").bps, 650);
    assert.equal(venueQuoteFor(poly, "away").bps, 9350);
    assert.equal(venueQuoteFor(poly, "home").spreadBps, 100);
    const m = matchVenues(bears, { polymarket: [poly], kalshi: [kalshi], notes: {} });
    assert.equal(m.polymarket, null);
    assert.equal(m.kalshi?.id, kalshi.id);
  });
});

describe("the prices-card row", () => {
  it("a game live on Polymarket while Mantua's feed is pregame is shown but not synchronized", () => {
    const row = predictionMarketRowFor(event({}), { polymarket: poly, kalshi: null }, NOW);
    assert.ok(row);
    assert.equal(row.favorite, "Houston Texans", "the book's favourite, same team everywhere");
    assert.equal(row.favoriteSide, "away");
    assert.equal(row.bookBps, 6690);
    assert.ok(row.polymarket);
    assert.equal(row.polymarket.bps, 9350);
    assert.equal(row.polymarket.gapVsBookPoints, null);
    assert.match(row.polymarket.comparison, /not synchronized$/);
    assert.equal(row.venueComparison, "single");
    assert.equal(row.venueGapPoints, null);
    assert.equal(row.kalshi, null);
    assert.equal(row.kickoffEastern, "Sun 2026-11-08 16:05 EST");
  });

  it("like with like (Task 113): in play on Mantua's feed, both venues compare live against live", () => {
    const liveEvent = event({ status: "in_progress", startsAt: new Date(NOW - 3_600_000) });
    const row = predictionMarketRowFor(liveEvent, { polymarket: poly, kalshi }, NOW);
    assert.ok(row?.polymarket && row.kalshi);
    assert.match(row.polymarket.comparison, /^live — compared with Mantua's in-play estimate/);
    assert.match(
      row.kalshi.comparison,
      /^live — /,
      "Kalshi carries no live flag: live on our feed is live there",
    );
    assert.equal(row.polymarket.gapVsBookPoints, null, "never against the pregame line");
    assert.equal(row.venueComparison, "live");
    assert.equal(row.venueGapPoints, 65, "Polymarket 93.5 − Kalshi 28.5 for the same team");

    const pregameBoth = predictionMarketRowFor(
      event({}),
      { polymarket: { ...poly, live: false }, kalshi },
      NOW,
    );
    assert.ok(pregameBoth);
    assert.equal(pregameBoth.venueComparison, "pregame");
    assert.equal(pregameBoth.venueGapPoints, 65);

    const mixed = predictionMarketRowFor(event({}), { polymarket: poly, kalshi }, NOW);
    assert.ok(mixed);
    assert.equal(
      mixed.venueComparison,
      "mixed",
      "one venue in play, the other pregame: no venue gap",
    );
    assert.equal(mixed.venueGapPoints, null);
  });

  it("a pregame Kalshi match carries the gap venue − book and the spread and total lines", () => {
    const row = predictionMarketRowFor(bears, { polymarket: null, kalshi }, NOW);
    assert.ok(row?.kalshi);
    assert.equal(row.favorite, "Chicago Bears");
    assert.equal(row.bookBps, 7000);
    assert.equal(row.kalshi.bps, 7150);
    assert.equal(row.kalshi.comparison, "pregame");
    assert.equal(row.kalshi.gapVsBookPoints, 1.5);
    assert.equal(row.kalshi.spreadLine, "Kalshi: CHI −3.5 (58.5% to cover)");
    assert.equal(row.kalshi.totalLine, "Kalshi: O/U 47.5 (over 49.0%)");
  });

  it("no book line → the first venue's favourite, no gap, said plainly; no venue → no row", () => {
    const pre = { ...poly, live: false };
    const row = predictionMarketRowFor(
      event({ homeWinProbabilityBps: null }),
      { polymarket: pre, kalshi: null },
      NOW,
    );
    assert.ok(row?.polymarket);
    assert.equal(row.favorite, "Houston Texans");
    assert.equal(row.bookBps, null);
    assert.equal(row.polymarket.gapVsBookPoints, null);
    assert.equal(row.polymarket.comparison, "no sportsbook line on Mantua's feed");
    assert.equal(predictionMarketRowFor(event({}), { polymarket: null, kalshi: null }, NOW), null);
  });
});

describe("reading the venues", () => {
  it("a failing venue becomes a note, the other still loads, and the cache holds for a minute", async () => {
    clearVenueCache();
    let polyCalls = 0;
    const fetchers = {
      polymarket: () => {
        polyCalls += 1;
        return Promise.resolve([poly]);
      },
      kalshi: () => Promise.reject(new Error("Kalshi API responded 429 for KXNFLGAME")),
    };
    const set = await readVenues(fetchers, ["polymarket", "kalshi"]);
    assert.equal(set.polymarket?.length, 1);
    assert.equal(set.kalshi, null);
    assert.match(set.notes.kalshi ?? "", /429/);
    assert.equal(set.notes.polymarket, undefined);

    const a = await readVenuesCached(fetchers, ["polymarket"], "nfl", NOW);
    const b = await readVenuesCached(fetchers, ["polymarket"], "nfl", NOW + 30_000);
    assert.equal(a, b, "same object within the TTL");
    assert.equal(polyCalls, 2, "one from readVenues, one from the first cached read");
    await readVenuesCached(fetchers, ["polymarket"], "nfl", NOW + 61_000);
    assert.equal(polyCalls, 3, "refetched after the TTL");
    const missing = await readVenues({}, ["kalshi"]);
    assert.match(missing.notes.kalshi ?? "", /not configured/);
  });
});
