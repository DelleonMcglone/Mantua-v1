import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  analyzePrompt,
  assessmentTone,
  factorStateLabel,
  gapLabel,
  paperTradeChips,
  paperTradePrompt,
  pctOf,
  priorityTone,
  referenceLabel,
} from "./slate-card-core.ts";

describe("slate card helpers (Task 110)", () => {
  it("formats gaps with a sign and unknowns as a dash", () => {
    assert.equal(gapLabel(16.3), "+16.3");
    assert.equal(gapLabel(-29.1), "−29.1");
    assert.equal(gapLabel(0), "0.0");
    assert.equal(gapLabel(null), "—");
    assert.equal(pctOf(7820), "78.2%");
    assert.equal(pctOf(null), "—");
  });
  it("no assessment tone reads as go: audits and research warn, monitor and paper are neutral-positive", () => {
    assert.equal(assessmentTone("Audit forecast"), "warn");
    assert.equal(assessmentTone("Research further"), "warn");
    assert.equal(assessmentTone("Paper trade"), "up");
    assert.equal(assessmentTone("Pass"), "neutral");
    assert.equal(priorityTone("High"), "warn");
    assert.equal(priorityTone(null), "neutral");
  });
  it("prompts name the matchup and keep paper trading simulated", () => {
    assert.equal(analyzePrompt("Cardinals @ Seahawks"), "Analyze Cardinals @ Seahawks in depth.");
    assert.match(
      paperTradePrompt("Commanders", "Rams @ Commanders"),
      /^Paper trade \$25 on Commanders/,
    );
    assert.match(
      paperTradePrompt("Commanders", "Rams @ Commanders"),
      /Do not execute any real trade/,
    );
    // Either side can be paper traded; an older stored brief has one side.
    assert.deepEqual(
      paperTradeChips(
        {
          paperTrade: { providerEventId: "401", outcomeIndex: 1, team: "Eagles" },
          paperSides: [
            { outcomeIndex: 1, team: "Eagles" },
            { outcomeIndex: 0, team: "Cowboys" },
          ],
        },
        "Eagles @ Cowboys",
      ).map((c) => c.label),
      ["Paper trade Eagles ($25)", "Paper trade Cowboys ($25)"],
    );
    assert.deepEqual(
      paperTradeChips(
        { paperTrade: { providerEventId: "401", outcomeIndex: 1, team: "Eagles" } },
        "Eagles @ Cowboys",
      ).map((c) => c.text),
      [paperTradePrompt("Eagles", "Eagles @ Cowboys")],
    );
    assert.deepEqual(paperTradeChips({ paperTrade: null, paperSides: [] }, "A @ B"), []);
    assert.equal(referenceLabel("book"), "Book");
    assert.equal(factorStateLabel("interpreted"), "model");
  });
});

describe("prediction-market and research helpers (Task 111 / 112)", async () => {
  const {
    hasKalshi,
    hasPolymarket,
    isResearchAssessment,
    paidServicePrompt,
    predictionMarketsPrompt,
    researchFurtherPrompt,
    usdShort,
  } = await import("./slate-card-core.ts");
  it("formats liquidity and detects a Polymarket scan", () => {
    assert.equal(usdShort(434352.4), "$434k");
    assert.equal(usdShort(3_065_442), "$3.1M");
    assert.equal(usdShort(850), "$850");
    assert.equal(usdShort(null), "—");
    const header = {
      title: "",
      dateLabel: "",
      dataCheckedAt: "",
      dataAsOf: null,
      counts: { scheduled: 0, live: 0, completed: 0, postponed: 0 },
      mantuaMarketsOpen: 0,
    };
    assert.equal(hasPolymarket({ header }), false);
    assert.equal(hasPolymarket({ header: { ...header, polymarketMatched: 0 } }), true);
    assert.equal(hasKalshi({ header }), false);
    assert.equal(hasKalshi({ header: { ...header, kalshiMatched: 2 } }), true);
    assert.match(
      predictionMarketsPrompt("Cardinals @ Seahawks"),
      /^What do Polymarket and Kalshi say about Cardinals @ Seahawks/,
    );
  });
  it("venue gaps read like with like: pregame, live vs live, or not synchronized (Task 113)", async () => {
    const { venueGapLine } = await import("./slate-card-core.ts");
    assert.equal(
      venueGapLine({ venueGaps: { polymarket: 2, kalshi: -1.5 }, venueComparison: "live vs live" }),
      "Polymarket +2.0 · Kalshi −1.5 (live vs live)",
    );
    assert.equal(
      venueGapLine({
        venueGaps: { polymarket: null, kalshi: null },
        venueComparison: "not synchronized",
      }),
      "not synchronized — venue in play, Mantua's feed pregame",
    );
    assert.equal(
      venueGapLine({ venueGaps: { polymarket: null, kalshi: null }, venueComparison: "none" }),
      null,
    );
  });
  it("Research further and Audit forecast get the research chip; its prompts name the cost and forbid real trades", () => {
    assert.equal(isResearchAssessment("Research further"), true);
    assert.equal(isResearchAssessment("Audit forecast"), true);
    assert.equal(isResearchAssessment("Paper trade"), false);
    assert.equal(isResearchAssessment(null), false);
    assert.match(researchFurtherPrompt("Cardinals @ Seahawks"), /No real trades\.$/);
    assert.match(researchFurtherPrompt("Cardinals @ Seahawks"), /Polymarket and Kalshi/);
    const p = paidServicePrompt(
      {
        name: "injury-news",
        description: "",
        price: "$0.02",
        url: "https://svc.example/x",
        chains: ["eip155:5042"],
        payable: true,
        keyword: "NFL injury news",
      },
      "Who starts at quarterback?",
    );
    assert.match(p, /injury-news \(https:\/\/svc\.example\/x, \$0\.02 per call\)/);
    assert.match(p, /State the cost you paid/);
  });
});
