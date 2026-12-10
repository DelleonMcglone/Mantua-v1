/**
 * Task 116 — `mantua_compare_platforms` as pricing rows: only Mantua's
 * price is executable on Mantua, and a platform without a price stays
 * visible without one.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { comparePlatformsAdapter } from "./adapter-platforms.ts";
import type { VenueComparison } from "./visualization-types.ts";

const ctx = { steps: [] };

void describe("comparePlatformsAdapter", () => {
  const platform = (name: string, over: Record<string, unknown> = {}) => ({
    platform: name,
    label: name[0].toUpperCase() + name.slice(1),
    status: "ok",
    priceBps: 6200,
    priceBasis: "pool quote",
    priceAsOf: "2026-12-10T01:59:00.000Z",
    live: false,
    fee: { rule: "0.5% of the stake", ratesConfirmed: true },
    ...over,
  });
  const result = (platforms: unknown[]) => ({
    status: "ok",
    checkedAt: "2026-12-10T02:00:00.000Z",
    results: [
      {
        providerEventId: "401",
        matchup: "DAL at PHI",
        team: "Philadelphia Eagles",
        phase: "pregame",
        platforms,
      },
    ],
  });

  void it("marks only Mantua's price executable and carries quote type, time and fee", () => {
    const [v] = comparePlatformsAdapter(
      result([
        platform("mantua"),
        platform("polymarket", {
          priceBps: 6550,
          priceBasis: "ask",
          fee: { rule: "none", ratesConfirmed: true },
        }),
        platform("kalshi", {
          priceBps: 6300,
          fee: { rule: "7% × p × (1−p)", ratesConfirmed: false },
        }),
      ]),
      ctx,
    ) as VenueComparison[];
    const quotes = v.rows[0]?.quotes ?? [];
    assert.deepEqual(
      quotes.map((q) => q.executable),
      [true, false, false],
    );
    assert.equal(quotes[1]?.quoteType, "ask");
    assert.match(quotes[2]?.note ?? "", /rates not confirmed first-hand/);
  });

  void it("calls Mantua's price executable only before kickoff and only when it was read", () => {
    const quoteOf = (data: unknown) =>
      (comparePlatformsAdapter(data, ctx)[0] as VenueComparison).rows[0]?.quotes[0];
    const live = result([
      platform("mantua", { live: true }),
      platform("polymarket", { live: true }),
    ]);
    assert.equal(quoteOf(live).executable, false);
    const inPlay = result([platform("mantua"), platform("polymarket")]);
    (inPlay.results[0] as { phase: string }).phase = "live";
    assert.equal(quoteOf(inPlay).executable, false);
    const unread = result([platform("mantua", { priceBps: null }), platform("polymarket")]);
    assert.equal(quoteOf(unread).executable, false);
  });

  void it("gives the two sides of one game different chart ids", () => {
    const eagles = comparePlatformsAdapter(result([platform("mantua")]), ctx)[0];
    const other = result([platform("mantua")]);
    (other.results[0] as { team: string }).team = "Dallas Cowboys";
    assert.notEqual(comparePlatformsAdapter(other, ctx)[0]?.id, eagles.id);
  });

  void it("keeps no-market and unavailable platforms visible without a price", () => {
    const [v] = comparePlatformsAdapter(
      result([
        platform("mantua", { status: "no_market", note: "no market" }),
        platform("polymarket"),
        platform("kalshi", { status: "unavailable", note: "down" }),
      ]),
      ctx,
    ) as VenueComparison[];
    assert.deepEqual(
      v.rows[0]?.quotes.map((q) => [q.bps, q.note?.slice(0, 11)]),
      [
        [null, "no market f"],
        [6200, "Fee: 0.5% o"],
        [null, "unavailable"],
      ],
    );
  });

  void it("draws nothing when no platform has a price, or there is no match", () => {
    const none = result([platform("mantua", { status: "no_market" })]);
    assert.deepEqual(comparePlatformsAdapter(none, ctx), []);
    assert.deepEqual(comparePlatformsAdapter({ status: "no_match" }, ctx), []);
  });
});
