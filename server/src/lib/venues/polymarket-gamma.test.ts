import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  GAMMA_HOST,
  MANTUA_USER_AGENT,
  PolymarketGamma,
  quoteFromEvent,
} from "./polymarket-gamma.ts";
import type { ProviderTeam } from "../sports/provider.ts";

const home: ProviderTeam = {
  providerId: "12",
  key: "nfl:KC",
  name: "Kansas City Chiefs",
  abbreviation: "KC",
};
const away: ProviderTeam = {
  providerId: "24",
  key: "nfl:LAC",
  name: "Los Angeles Chargers",
  abbreviation: "LAC",
};

/** A Gamma event as the API returns it: list fields are JSON *strings*. */
const gammaEvent = (markets: unknown[] = [moneyline()]) => ({
  id: "12345",
  slug: "nfl-lac-kc-2026-10-18",
  title: "Chargers vs. Chiefs",
  startDate: "2026-10-18T20:25:00Z",
  markets,
});

function moneyline(over: Record<string, unknown> = {}) {
  return {
    conditionId: "0xabc",
    question: "Chargers vs. Chiefs",
    outcomes: '["Chargers","Chiefs"]',
    outcomePrices: '["0.365","0.635"]',
    clobTokenIds: '["111","222"]',
    sportsMarketType: "moneyline",
    bestBid: 0.63,
    bestAsk: 0.64,
    ...over,
  };
}

void describe("quoteFromEvent (Task 100)", () => {
  void it("reads the home and away prices from the moneyline market, in bps", () => {
    const q = quoteFromEvent(gammaEvent(), home, away);
    assert.ok(q);
    assert.equal(q.conditionId, "0xabc");
    assert.equal(q.homeIndex, 1);
    assert.equal(q.homePriceBps, 6350);
    assert.equal(q.awayPriceBps, 3650);
    assert.equal(q.homeTokenId, "222");
    assert.equal(q.quoteType, "outcome_price");
    assert.deepEqual(q.raw, {
      outcomes: ["Chargers", "Chiefs"],
      outcomePrices: ["0.365", "0.635"],
      bestBid: 0.63,
      bestAsk: 0.64,
    });
  });

  void it("accepts list fields already parsed as arrays", () => {
    const m = moneyline({
      outcomes: ["Chiefs", "Chargers"],
      outcomePrices: ["0.6", "0.4"],
      clobTokenIds: ["1", "2"],
    });
    const q = quoteFromEvent(gammaEvent([m]), home, away);
    assert.ok(q);
    assert.equal(q.homeIndex, 0);
    assert.equal(q.homePriceBps, 6000);
    assert.equal(q.homeTokenId, "1");
  });

  void it("returns null with a reason when the event, market or prices are unusable", () => {
    assert.equal(quoteFromEvent(null, home, away), null);
    assert.equal(quoteFromEvent({ markets: [] }, home, away), null);
    assert.equal(
      quoteFromEvent(gammaEvent([moneyline({ outcomePrices: '["x","y"]' })]), home, away),
      null,
    );
    assert.equal(
      quoteFromEvent(gammaEvent([moneyline({ outcomePrices: '["1.2","0.1"]' })]), home, away),
      null,
    );
    assert.equal(
      quoteFromEvent(gammaEvent([moneyline({ outcomes: '["Yes","No"]' })]), home, away),
      null,
    );
  });
});

void describe("PolymarketGamma", () => {
  void it("asks the documented host for the slug with Mantua's own User-Agent and no key", async () => {
    const seen: { url: string; ua: string | null }[] = [];
    const fake: typeof fetch = (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      seen.push({ url, ua: new Headers(init?.headers).get("user-agent") });
      return Promise.resolve(new Response(JSON.stringify([gammaEvent()]), { status: 200 }));
    };
    const client = new PolymarketGamma(fake);
    const event = await client.eventBySlug("nfl-lac-kc-2026-10-18");
    assert.equal(seen[0]?.url, `${GAMMA_HOST}/events?slug=nfl-lac-kc-2026-10-18`);
    assert.equal(seen[0]?.ua, MANTUA_USER_AGENT);
    assert.equal((event as { slug?: string } | null)?.slug, "nfl-lac-kc-2026-10-18");
  });

  void it("an empty list means the venue has no such event: null, not an error", async () => {
    const fake: typeof fetch = () => Promise.resolve(new Response("[]", { status: 200 }));
    assert.equal(await new PolymarketGamma(fake).eventBySlug("nfl-x-y-2026-01-01"), null);
  });
});
