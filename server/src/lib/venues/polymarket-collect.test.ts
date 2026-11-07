import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { collectVenueRows, planVenueCandidates } from "./polymarket-plan.ts";
import { at, ev } from "./polymarket-fixture.ts";

const none = { recorded: new Map() };

void describe("collectVenueRows (Task 100)", () => {
  void it("one GET per candidate; unmatched slugs and unusable quotes are counted, never invented", async () => {
    const asked: string[] = [];
    const source = {
      eventBySlug: (slug: string) => {
        asked.push(slug);
        if (slug.includes("jax-bal")) {
          return Promise.resolve({
            markets: [
              {
                conditionId: "0xc",
                outcomes: '["Ravens","Jaguars"]',
                outcomePrices: '["0.715","0.285"]',
                clobTokenIds: '["tok","tok2"]',
                sportsMarketType: "moneyline",
              },
            ],
          });
        }
        if (slug.includes("kc-den")) return Promise.resolve({ markets: [] });
        return Promise.resolve(null);
      },
    };
    const events = [
      ev(),
      ev({
        providerEventId: "402",
        home: { providerId: "3", key: "nfl:DEN", name: "Denver Broncos", abbreviation: "DEN" },
        away: { providerId: "4", key: "nfl:KC", name: "Kansas City Chiefs", abbreviation: "KC" },
      }),
      ev({
        providerEventId: "403",
        home: { providerId: "5", key: "nfl:SF", name: "San Francisco 49ers", abbreviation: "SF" },
        away: { providerId: "6", key: "nfl:LA", name: "Los Angeles Rams", abbreviation: "LAR" },
      }),
    ];
    const candidates = planVenueCandidates(events, none, at(2));
    const out = await collectVenueRows(candidates, source, at(2));
    assert.deepEqual(asked, [
      "nfl-jax-bal-2026-11-06",
      "nfl-kc-den-2026-11-06",
      "nfl-lar-sf-2026-11-06",
    ]);
    assert.equal(out.rows.length, 1);
    assert.equal(out.rows[0]?.providerEventId, "401");
    assert.deepEqual(out.unquoted, ["nfl-kc-den-2026-11-06"]);
    assert.deepEqual(out.unmatched, ["nfl-lar-sf-2026-11-06"]);
    assert.equal(out.failed, 0);
  });

  void it("a venue error on one game does not stop the others", async () => {
    const source = {
      eventBySlug: (slug: string) =>
        slug.includes("jax-bal") ? Promise.reject(new Error("boom")) : Promise.resolve(null),
    };
    const candidates = planVenueCandidates([ev(), ev({ providerEventId: "402" })], none, at(2));
    const out = await collectVenueRows(candidates, source, at(2));
    assert.equal(out.failed, 2);
    assert.equal(out.rows.length, 0);
  });
});
