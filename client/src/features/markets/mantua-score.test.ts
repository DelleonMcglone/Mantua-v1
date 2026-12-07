import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { edgeLabel, edgePoints, platformEdges, scoreLine, scoresByEvent } from "./mantua-score.ts";

void describe("the Mantua score line", () => {
  void it("names the home team when Mantua rates it above the price", () => {
    assert.deepEqual(scoreLine(6410, 6080), {
      side: 0,
      probability: "64.1%",
      edge: "+3.3",
      edgePoints: 3.3,
    });
  });

  void it("names the away team when Mantua rates the home team below the price", () => {
    // Home 60.0% against a 64.0% price: the away side is 40.0% against 36.0%.
    assert.deepEqual(scoreLine(6000, 6400), {
      side: 1,
      probability: "40.0%",
      edge: "+4.0",
      edgePoints: 4,
    });
  });

  void it("shows no edge without a price, and names Mantua's favourite", () => {
    assert.deepEqual(scoreLine(4200, undefined), {
      side: 1,
      probability: "58.0%",
      edge: null,
      edgePoints: null,
    });
  });

  void it("is one calculation: Mantua minus the market, in points", () => {
    assert.equal(edgePoints(7100, 5800), 13);
    assert.equal(edgePoints(4000, 4580), -5.8);
    assert.equal(edgeLabel(-5.8), "−5.8");
    assert.equal(edgeLabel(0), "0.0");
  });
});

void describe("scores by game", () => {
  void it("is empty while the score is off or not loaded", () => {
    assert.equal(scoresByEvent(null).size, 0);
    assert.equal(scoresByEvent({ status: "off", scores: [] }).size, 0);
  });

  void it("keeps valid probabilities only", () => {
    const m = scoresByEvent({
      status: "on",
      scores: [
        { providerEventId: "1", homeBps: 6410, computedAt: "x" },
        { providerEventId: "2", homeBps: 10_000, computedAt: "x" },
        { providerEventId: "3", homeBps: Number.NaN, computedAt: "x" },
      ],
    });
    assert.deepEqual([...m.entries()], [["1", 6410]]);
  });
});

void describe("the edge against each platform", () => {
  void it("is Mantua minus that platform's price, skipping in-play and unpriced rows", () => {
    assert.deepEqual(
      platformEdges(6410, [
        { label: "Mantua", priceBps: null, live: false },
        { label: "Polymarket", priceBps: 6250, live: false },
        { label: "Kalshi", priceBps: 6600, live: false },
        { label: "Other", priceBps: 5000, live: true },
      ]),
      [
        { label: "Polymarket", edge: "+1.6" },
        { label: "Kalshi", edge: "−1.9" },
      ],
    );
  });
});
