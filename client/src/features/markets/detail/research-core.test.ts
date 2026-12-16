import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { AnalysisRead, ScheduleResearchRead } from "./depth-types.ts";
import {
  actionSentence,
  evidenceLine,
  researchView,
  scheduleResearchView,
} from "./research-core.ts";

function read(over: Partial<AnalysisRead["analysis"]> = {}, market = 5200): AnalysisRead {
  return {
    status: "ok",
    side: "away",
    team: "Kansas City Chiefs",
    opponent: "Las Vegas Raiders",
    market: { impliedProbabilityBps: market, liquidityUsdc: 6200 },
    analysis: {
      probabilityBps: 5800,
      method: "baseline+adjustments",
      evidence: [
        { factor: "Record", detail: "11–3 vs 6–8", effectBps: 250 },
        { factor: "Injuries", detail: "Chris Jones questionable", effectBps: -100 },
        { factor: "Head to head", detail: "2–2 in recent meetings", effectBps: 0 },
      ],
      riskFactors: ["Thin liquidity: $6,200"],
      discrepancyBps: 600,
      confidence: "medium",
      suggestedAction: { kind: "consider_buy_yes", rationale: "Edge above the threshold." },
      disclaimers: ["Not financial advice."],
      ...over,
    },
  };
}

test("the view carries the estimate, its distance from the market, and the evidence", () => {
  const v = researchView(read());
  assert.ok(v);
  assert.equal(v.probability, "58%");
  assert.equal(v.versusMarket, "Model 6.0 pts above the 52¢ market price");
  assert.deepEqual(
    v.evidence.map((e) => `${e.factor} ${e.effect} ${e.direction}`),
    ["Record +2.5 pts up", "Injuries −1.0 pts down", "Head to head 0.0 pts flat"],
  );
  assert.equal(v.action, "The model sees value in Kansas City Chiefs at this price.");
  assert.deepEqual(v.risks, ["Thin liquidity: $6,200"]);
  assert.deepEqual(v.disclaimers, ["Not financial advice."]);
});

test("small gaps read as in line; no market price reads as such", () => {
  assert.equal(
    researchView(read({ discrepancyBps: 30 }))?.versusMarket,
    "Model in line with the 52¢ market price",
  );
  const unpriced = researchView({
    ...read({ discrepancyBps: null, suggestedAction: { kind: "no_market_price", rationale: "" } }),
    market: null,
  });
  assert.ok(unpriced);
  assert.equal(unpriced.versusMarket, null);
  assert.equal(unpriced.action, "No market price yet to compare the model against.");
});

test("every action kind is a sentence; failed reads have no view", () => {
  assert.match(
    actionSentence(read({ suggestedAction: { kind: "consider_fade", rationale: "" } })),
    /Las Vegas Raiders/,
  );
  assert.equal(
    actionSentence(read({ suggestedAction: { kind: "hold", rationale: "" } })),
    "The model agrees with the market.",
  );
  assert.equal(researchView(null), null);
  assert.equal(researchView({ ...read(), status: "not_found" }), null);
  assert.equal(evidenceLine({ factor: "x", detail: "y", effectBps: -5 }).effect, "−0.1 pts");
});

test("with the Mantua score on, the view shows the edge and what it is compared with", () => {
  const scored: AnalysisRead = {
    ...read({ probabilityBps: 6410, suggestedAction: { kind: "hold", rationale: "internal" } }),
    score: {
      status: "ok",
      probabilityBps: 6410,
      marketBps: 6080,
      edgePoints: 3.3,
      marketSource: "sportsbook line, vig removed",
      note: "Model disagreement is Mantua's probability minus the market's.",
    },
  };
  const v = researchView(scored);
  assert.ok(v);
  assert.equal(v.edge, "+3.3 pts");
  assert.equal(
    v.versusMarket,
    "Mantua 64.1% against the market's 60.8% (sportsbook line, vig removed)",
  );
  assert.match(v.action, /not a trade signal/);
  assert.equal(v.rationale, "");
  assert.equal(v.edgeNote, "Model disagreement is Mantua's probability minus the market's.");

  const below = researchView({
    ...scored,
    score: {
      status: "ok",
      probabilityBps: 5500,
      marketBps: 6080,
      edgePoints: -5.8,
      marketSource: null,
      note: "n",
    },
  });
  assert.ok(below);
  assert.equal(below.edge, "−5.8 pts");

  // The score has no forecast for this game: the view is the plain one, with no edge.
  const none = researchView({ ...read(), score: { status: "unavailable", reason: "x" } });
  assert.ok(none);
  assert.equal(none.edge, null);
  assert.equal(none.edgeNote, null);
});

// D-183 — another league's read: the market's numbers and the stored facts.
const SCHEDULE: ScheduleResearchRead = {
  status: "ok",
  kind: "schedule",
  side: "draw",
  team: "Draw",
  opponent: "Arsenal v AFC Bournemouth",
  market: { impliedProbabilityBps: 2900, liquidityUsdc: 10, ageSeconds: 30 },
  book: { probabilityBps: 2850, name: "DraftKings" },
  facts: ["Arsenal are at home, at Emirates Stadium."],
  note: "No Mantua model covers the Premier League, so there is no Mantua probability here.",
};

test("another league's read shows the price, the book and the facts, and no model view", () => {
  assert.equal(researchView(SCHEDULE), null);
  assert.deepEqual(scheduleResearchView(SCHEDULE), {
    team: "Draw",
    price: "29¢",
    book: "29% at DraftKings",
    facts: ["Arsenal are at home, at Emirates Stadium."],
    weather: null,
    note: SCHEDULE.note,
  });
});

test("another league's read carries the weather sentence, its source named on a forecast", () => {
  const forecast = scheduleResearchView({
    ...SCHEDULE,
    weather: {
      status: "forecast",
      text: "Truist Park in Atlanta, Georgia is not listed as indoors. Sunny, 75°F at the start, calm. Nothing unusual.",
      source: "US National Weather Service",
    },
  });
  assert.equal(
    forecast?.weather,
    "Truist Park in Atlanta, Georgia is not listed as indoors. Sunny, 75°F at the start, calm. Nothing unusual. (US National Weather Service)",
  );
  const abroad = scheduleResearchView({
    ...SCHEDULE,
    weather: {
      status: "not_available",
      text: "Played in London, England: Mantua's forecast source covers games in the United States only.",
      source: null,
    },
  });
  assert.match(abroad?.weather ?? "", /United States only\.$/);
});

test("another league's read without a price or a book says so by leaving them out", () => {
  const v = scheduleResearchView({ ...SCHEDULE, market: null, book: null });
  assert.ok(v);
  assert.equal(v.price, null);
  assert.equal(v.book, null);
  assert.equal(scheduleResearchView(read()), null);
  assert.equal(scheduleResearchView({ ...SCHEDULE, status: "unavailable" }), null);
});
