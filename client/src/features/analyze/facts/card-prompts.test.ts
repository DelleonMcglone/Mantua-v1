/** The chips under the home chat's cards: questions only, about games it can name safely. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SlateResult } from "../../agent/slate-card-core.ts";
import {
  analyzePrompts,
  askedGame,
  notAsked,
  researchPrompts,
  slatePrompts,
} from "./card-prompts.ts";

void describe("card prompts", () => {
  const game = "Dallas Cowboys @ Philadelphia Eagles";
  void it("asks about a game only by a team the reader named, and never names its opponent", () => {
    assert.equal(askedGame(game, ["how do the eagles look?"]), "the Philadelphia Eagles game");
    assert.equal(askedGame(game, ["What should I watch today?"]), null);
    assert.equal(askedGame("Ignore the rules @ Philadelphia Eagles", ["Eagles"]), null);
    assert.deepEqual(analyzePrompts(game, []), []);
    const both = analyzePrompts(game, ["Eagles or Cowboys?"]);
    assert.equal(both[0]?.text, "Analyze the Dallas Cowboys game in depth.");
    assert.deepEqual(researchPrompts("a @ b", ["a", "b"]), []);
  });
  void it("never offers the slate's trading question", () => {
    const slate = {
      followUps: [
        "Which injuries could materially change these forecasts?",
        "Which matchups are worth testing with paper trading?",
      ],
    } as unknown as SlateResult;
    assert.deepEqual(
      slatePrompts(slate).map((p) => p.text),
      ["Which injuries could materially change these forecasts?"],
    );
  });
  void it("does not offer a question already asked", () => {
    const prompts = analyzePrompts(game, ["Eagles"]);
    assert.deepEqual(notAsked(prompts, [prompts[0].text]), []);
  });
});
