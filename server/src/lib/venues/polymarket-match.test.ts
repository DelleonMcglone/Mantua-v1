import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  homeOutcomeIndex,
  POLYMARKET_TERMS_EFFECTIVE_DATE,
  polymarketEventSlug,
  polymarketTeamCode,
  selectMoneylineMarket,
} from "./polymarket-match.ts";
import type { ProviderEvent } from "../sports/provider.ts";

function ev(over: Partial<ProviderEvent> = {}): ProviderEvent {
  return {
    providerEventId: "401772510",
    league: "nfl",
    // Sunday 2026-10-18 16:25 ET = 20:25 UTC
    startsAt: Date.parse("2026-10-18T20:25:00Z") / 1000,
    status: "scheduled",
    home: { providerId: "12", key: "nfl:KC", name: "Kansas City Chiefs", abbreviation: "KC" },
    away: {
      providerId: "24",
      key: "nfl:LAC",
      name: "Los Angeles Chargers",
      abbreviation: "LAC",
    },
    ...over,
  };
}

void describe("polymarketTeamCode (Task 100)", () => {
  void it("lower-cases the canonical abbreviation and maps the three odd spellings", () => {
    assert.equal(polymarketTeamCode("KC"), "kc");
    assert.equal(polymarketTeamCode("nfl:LAC"), "lac");
    assert.equal(polymarketTeamCode("JAC"), "jax");
    assert.equal(polymarketTeamCode("LA"), "lar");
    assert.equal(polymarketTeamCode("WAS"), "was");
    assert.equal(polymarketTeamCode("WSH"), "was");
  });
});

void describe("polymarketEventSlug", () => {
  void it("is nfl-{away}-{home}-{date} with the UTC date of kickoff (same as ET for a day game)", () => {
    assert.equal(polymarketEventSlug(ev()), "nfl-lac-kc-2026-10-18");
  });

  void it("a night ET kickoff that is already the next UTC day takes the UTC date, as the venue does", () => {
    // Thursday 2026-11-05 20:15 ET = Friday 2026-11-06 01:15 UTC; the venue's
    // event for that game is nfl-jax-bal-2026-11-06 (verified 2026-11-07).
    const e = ev({ startsAt: Date.parse("2026-11-06T01:15:00Z") / 1000 });
    assert.equal(polymarketEventSlug(e), "nfl-lac-kc-2026-11-06");
  });

  void it("a 7 pm ET kickoff in EST is already the next UTC day", () => {
    // Sunday 2026-11-08 19:00 EST = Monday 2026-11-09 00:00 UTC
    const e = ev({ startsAt: Date.parse("2026-11-09T00:00:00Z") / 1000 });
    assert.equal(polymarketEventSlug(e), "nfl-lac-kc-2026-11-09");
  });
});

void describe("homeOutcomeIndex", () => {
  const home = ev().home;
  const away = ev().away;
  void it("finds the home team by nickname, whichever order the venue lists them", () => {
    assert.equal(homeOutcomeIndex(["Chargers", "Chiefs"], home, away), 1);
    assert.equal(homeOutcomeIndex(["Kansas City Chiefs", "Los Angeles Chargers"], home, away), 0);
  });
  void it("refuses when a side is missing, doubled or the market is not two-way", () => {
    assert.equal(homeOutcomeIndex(["Yes", "No"], home, away), null);
    assert.equal(homeOutcomeIndex(["Chiefs", "Chiefs"], home, away), null);
    assert.equal(homeOutcomeIndex(["Chiefs"], home, away), null);
    assert.equal(homeOutcomeIndex(["Chiefs", "Chargers", "Tie"], home, away), null);
  });
});

void describe("selectMoneylineMarket", () => {
  const home = ev().home;
  const away = ev().away;
  const ml = {
    conditionId: "0xml",
    outcomes: ["Chargers", "Chiefs"],
    sportsMarketType: "moneyline",
  };
  const spread = {
    conditionId: "0xsp",
    outcomes: ["Chargers", "Chiefs"],
    sportsMarketType: "spreads",
  };
  const total = { conditionId: "0xto", outcomes: ["Over", "Under"] };
  void it("prefers the market the venue labels moneyline", () => {
    assert.equal(selectMoneylineMarket([total, spread, ml], home, away)?.conditionId, "0xml");
  });
  void it("without a label, takes the only two-way market naming both teams", () => {
    const unlabeled = { conditionId: "0xu", outcomes: ["Chiefs", "Chargers"] };
    assert.equal(selectMoneylineMarket([total, unlabeled], home, away)?.conditionId, "0xu");
  });
  void it("returns null when nothing qualifies or two unlabeled markets both qualify", () => {
    assert.equal(selectMoneylineMarket([total], home, away), null);
    const a = { conditionId: "a", outcomes: ["Chiefs", "Chargers"] };
    const b = { conditionId: "b", outcomes: ["Chargers", "Chiefs"] };
    assert.equal(selectMoneylineMarket([a, b], home, away), null);
  });
});

void describe("POLYMARKET_TERMS_EFFECTIVE_DATE", () => {
  void it("is the date the D-139 reading was made under", () => {
    assert.equal(POLYMARKET_TERMS_EFFECTIVE_DATE, "2026-08-11");
  });
});
