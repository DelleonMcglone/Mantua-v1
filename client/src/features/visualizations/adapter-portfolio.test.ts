/**
 * Task 118 — portfolio exposure: real and simulated apart, unpriced
 * positions out of the shares, arithmetic only.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { paperPortfolioAdapter, portfolioAdapter } from "./adapter-portfolio.ts";
import type { PortfolioExposure } from "./visualization-types-p1.ts";

const ctx = { steps: [] };
const pos = (
  marketId: string,
  eventId: string,
  valueUsd: number | null,
  pnlUsd: number | null = 0,
) => ({
  marketId,
  providerEventId: eventId,
  label: `Team ${marketId} to win`,
  side: "yes",
  state: "OPEN",
  valueUsd,
  pnlUsd,
});

void describe("portfolioAdapter", () => {
  void it("ranks positions by value and states the largest position and game", () => {
    const [v] = portfolioAdapter(
      { marketPositions: [pos("a", "g1", 20, 2), pos("b", "g1", 30, -1), pos("c", "g2", 50, 5)] },
      ctx,
    ) as PortfolioExposure[];
    assert.equal(v.simulated, false);
    assert.equal(v.totalUsd, 100);
    assert.deepEqual(
      v.rows.map((r) => r.id),
      ["c:yes", "b:yes", "a:yes"],
    );
    assert.deepEqual(v.largestPosition, { label: "Team c to win", share: 0.5 });
    // Two positions on game g1 add up to the same half.
    assert.deepEqual(v.largestEvent, { share: 0.5, positions: 2 });
    assert.match(v.notes[0] ?? "", /Real positions/);
  });

  void it("keeps both sides of one market apart, and charts only open markets", () => {
    const [v] = portfolioAdapter(
      {
        marketPositions: [
          pos("a", "g1", 20),
          { ...pos("a", "g1", 5), side: "no" },
          { ...pos("z", "g9", 90), state: "RESOLVED" },
        ],
      },
      ctx,
    ) as PortfolioExposure[];
    assert.deepEqual(
      v.rows.map((r) => [r.id, r.label]),
      [
        ["a:yes", "Team a to win"],
        ["a:no", "Team a to win (NO)"],
      ],
    );
    assert.equal(v.totalUsd, 25);
    assert.match(
      v.notes.at(-1) ?? "",
      /1 position in markets that are no longer open is not shown/,
    );
  });

  void it("draws a read after a trade as another chart, and an identical read as the same", () => {
    const before = portfolioAdapter({ marketPositions: [pos("a", "g1", 20)] }, ctx)[0];
    const again = portfolioAdapter({ marketPositions: [pos("a", "g1", 20)] }, ctx)[0];
    const after = portfolioAdapter({ marketPositions: [pos("a", "g1", 45)] }, ctx)[0];
    assert.equal(before.id, again.id);
    assert.notEqual(before.id, after.id);
  });

  void it("lists an unpriced position and keeps it out of the shares", () => {
    const [v] = portfolioAdapter(
      { marketPositions: [pos("a", "g1", 40), pos("b", "g2", null, null)] },
      ctx,
    ) as PortfolioExposure[];
    assert.equal(v.unpriced, 1);
    assert.equal(v.totalUsd, 40);
    assert.equal(v.largestPosition?.share, 1);
    assert.equal(v.rows[1]?.valueUsd, null);
    // One priced game: no "largest game" claim.
    assert.equal(v.largestEvent, null);
    // Several games with one position each: the largest position already says it.
    const [spread] = portfolioAdapter(
      { marketPositions: [pos("a", "g1", 30), pos("b", "g2", 10)] },
      ctx,
    ) as PortfolioExposure[];
    assert.equal(spread.largestEvent, null);
  });

  void it("draws nothing for an empty portfolio, all unpriced, or a bad result", () => {
    assert.deepEqual(portfolioAdapter({ marketPositions: [] }, ctx), []);
    assert.deepEqual(portfolioAdapter({ marketPositions: [pos("a", "g1", null)] }, ctx), []);
    assert.deepEqual(portfolioAdapter({ balances: [] }, ctx), []);
    assert.deepEqual(portfolioAdapter(null, ctx), []);
    assert.deepEqual(portfolioAdapter({ marketPositions: [pos("a", "g1", -5)] }, ctx), []);
  });
});

void describe("paperPortfolioAdapter", () => {
  const paper = (id: string, status: string, markValueUsdc: number | null) => ({
    id,
    providerEventId: `g-${id}`,
    outcomeLabel: `Paper ${id}`,
    status,
    markValueUsdc,
    unrealizedPnlUsdc: 1.5,
  });

  void it("draws open simulated positions under their own title and id", () => {
    const [v] = paperPortfolioAdapter(
      {
        portfolio: {},
        positions: [paper("a", "open", 25), paper("b", "won", 40), paper("c", "open", 75)],
      },
      ctx,
    ) as PortfolioExposure[];
    assert.equal(v.simulated, true);
    assert.match(v.id, /^portfolio_exposure:paper:/);
    assert.match(v.title, /simulated/);
    assert.deepEqual(
      v.rows.map((r) => r.id),
      ["c", "a"],
    );
    assert.equal(v.totalUsd, 100);
    assert.match(v.notes[0] ?? "", /no USDC moved/);
  });

  void it("draws nothing with no paper portfolio or no open position", () => {
    assert.deepEqual(paperPortfolioAdapter({ portfolio: null }, ctx), []);
    assert.deepEqual(paperPortfolioAdapter({ positions: [paper("b", "lost", 0)] }, ctx), []);
  });
});
