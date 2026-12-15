import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildKalshiScheduleGames,
  kalshiEventDate,
  matchScheduleVenueGame,
  parsePolymarketGame,
  venueNameFits,
  type RawVenueGame,
} from "./venue-games.ts";

/** Shapes as Polymarket's Gamma API and Kalshi's trade API sent them on 2026-12-15. */
const polyNba = {
  slug: "nba-sas-cle-2026-12-16",
  title: "Spurs vs. Cavaliers",
  markets: [
    {
      sportsMarketType: "moneyline",
      outcomes: '["Spurs", "Cavaliers"]',
      outcomePrices: '["0.41", "0.59"]',
      bestBid: "0.40",
      bestAsk: "0.42",
      gameStartTime: "2026-12-17 00:30:00+00",
      liquidityNum: 50000,
    },
    {
      sportsMarketType: "spreads",
      outcomes: '["Spurs", "Cavaliers"]',
      outcomePrices: '["0.5","0.5"]',
    },
  ],
};
const polyEpl = {
  slug: "epl-bre-new-2026-12-19",
  title: "Brentford FC vs. Newcastle United FC",
  markets: [
    ["Brentford FC", "0.495", "0.49", "0.5"],
    ["Draw (Brentford FC vs. Newcastle United FC)", "0.25", "0.24", "0.26"],
    ["Newcastle United FC", "0.255", "0.25", "0.26"],
  ].map(([title, yes, bid, ask]) => ({
    sportsMarketType: "moneyline",
    groupItemTitle: title,
    outcomes: '["Yes", "No"]',
    outcomePrices: JSON.stringify([yes, String(1 - Number(yes))]),
    bestBid: bid,
    bestAsk: ask,
    gameStartTime: "2026-12-19 12:30:00+00",
    liquidityNum: 20000,
  })),
};
const kalshi = (ticker: string, label: string, bid: string, ask: string) => ({
  ticker,
  event_ticker: ticker.slice(0, ticker.lastIndexOf("-")),
  yes_sub_title: label,
  yes_bid_dollars: bid,
  yes_ask_dollars: ask,
});

void describe("other leagues' venue games (D-183)", () => {
  void it("fits a venue's name for a team to Mantua's, and only that team", () => {
    assert.equal(venueNameFits("Cleveland Cavaliers", "Cavaliers"), true);
    assert.equal(venueNameFits("Los Angeles Lakers", "Los Angeles L"), true);
    assert.equal(venueNameFits("Los Angeles Clippers", "Los Angeles L"), false);
    assert.equal(venueNameFits("Brentford", "Brentford FC"), true);
    assert.equal(venueNameFits("Lazio", "SS Lazio"), true);
    assert.equal(venueNameFits("Kennesaw State Owls", "Kennesaw State"), true);
    assert.equal(venueNameFits("Brighton & Hove Albion", "Brighton and Hove Albion FC"), true);
    assert.equal(venueNameFits("Bayern Munich", "FC Bayern München"), false, "unsure: no match");
    assert.equal(venueNameFits("LA Galaxy", "LA"), false, "too short to mean a team");
    assert.equal(venueNameFits("Manchester City", "Manchester United FC"), false);
    assert.equal(venueNameFits("Newcastle United", "Newcastle"), true);
    assert.equal(venueNameFits("Northern Illinois Huskies", "Illinois"), false, "not the middle");
    assert.equal(venueNameFits("Northern Illinois Huskies", "Northern Illinois"), true);
  });

  void it("reads a two-way Polymarket game and a soccer game's three markets", () => {
    const nba = parsePolymarketGame(polyNba);
    assert.ok(nba);
    assert.deepEqual(
      nba.teams.map((t) => [t.label, t.bps, t.bidBps, t.askBps]),
      [
        ["Spurs", 4100, 4000, 4200],
        ["Cavaliers", 5900, 5800, 6000],
      ],
    );
    assert.equal(nba.draw, null);
    assert.equal(nba.startUtc, "2026-12-17T00:30:00.000Z");
    const epl = parsePolymarketGame(polyEpl);
    assert.ok(epl);
    assert.deepEqual(
      epl.teams.map((t) => t.label),
      ["Brentford FC", "Newcastle United FC"],
    );
    assert.equal(epl.draw?.bps, 2500);
    assert.equal(parsePolymarketGame({ slug: "x-y-z", title: "Futures", markets: [] }), null);
  });

  void it("reads Kalshi's markets per game, with soccer's Tie, and leaves out a placeholder book", () => {
    const games = buildKalshiScheduleGames("KXEPLGAME", [
      kalshi("KXEPLGAME-26DEC29EVEMCI-TIE", "Tie", "0.20", "0.26"),
      kalshi("KXEPLGAME-26DEC29EVEMCI-MCI", "Manchester City", "0.52", "0.59"),
      kalshi("KXEPLGAME-26DEC29EVEMCI-EVE", "Everton", "0.16", "0.24"),
      // A 1¢–98¢ book with no trades is not a price: the whole game goes.
      kalshi("KXEPLGAME-26DEC29HULLEE-HUL", "Hull City", "0.01", "0.98"),
      kalshi("KXEPLGAME-26DEC29HULLEE-LEE", "Leeds United", "0.50", "0.59"),
    ]);
    assert.equal(games.length, 1);
    const [g] = games;
    assert.ok(g);
    assert.equal(g.dateEastern, "2026-12-29");
    assert.equal(g.draw?.bps, 2300);
    assert.equal(kalshiEventDate("KXNBAGAME-26DEC18LALMIN"), "2026-12-18");
  });

  void it("matches by both names and the time, whichever side the venue lists first", () => {
    const nba = parsePolymarketGame(polyNba) as RawVenueGame;
    const game = {
      homeTeam: "Cleveland Cavaliers",
      awayTeam: "San Antonio Spurs",
      startsAt: new Date("2026-12-17T00:30:00Z"),
    };
    const m = matchScheduleVenueGame(game, [nba]);
    assert.equal(m?.homeLabel, "Cavaliers");
    assert.equal(m.homeBps, 5900);
    assert.equal(m.awayBps, 4100);
    assert.equal(
      matchScheduleVenueGame({ ...game, startsAt: new Date("2026-12-18T00:30:00Z") }, [nba]),
      null,
      "a day later is another game",
    );
    assert.equal(
      matchScheduleVenueGame({ ...game, awayTeam: "Boston Celtics" }, [nba]),
      null,
      "one team fitting is not enough",
    );
    const [k] = buildKalshiScheduleGames("KXEPLGAME", [
      kalshi("KXEPLGAME-26DEC29EVEMCI-TIE", "Tie", "0.20", "0.26"),
      kalshi("KXEPLGAME-26DEC29EVEMCI-MCI", "Manchester City", "0.52", "0.59"),
      kalshi("KXEPLGAME-26DEC29EVEMCI-EVE", "Everton", "0.16", "0.24"),
    ]);
    assert.ok(k);
    const soccer = matchScheduleVenueGame(
      {
        homeTeam: "Everton",
        awayTeam: "Manchester City",
        startsAt: new Date("2026-12-29T20:00:00Z"),
      },
      [k],
    );
    assert.equal(soccer?.homeBps, 2000);
    assert.equal(soccer.awayBps, 5550);
    assert.equal(soccer.drawBps, 2300);
  });
});
