/**
 * Task 030 — summaries cite findings for every sentence, state no numbers
 * of their own, and fall back to the template when the model's fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import type { ModelClient } from "./agent/runtime.ts";
import { checkSummary, summarize } from "./summary.ts";

const F = [
  {
    key: "F-a",
    claim: "ESPN lists Carson Beck as out with a back injury.",
    status: "active" as const,
  },
  {
    key: "F-b",
    claim: "The official report lists Caleb Williams as questionable (ankle).",
    status: "active" as const,
  },
  { key: "F-c", claim: "ESPN reported Lamar Jackson as available.", status: "retracted" as const },
];
const reply = (t: string): ModelClient => ({
  create: () =>
    Promise.resolve({
      content: [{ type: "text", text: t }],
      stop_reason: "end_turn",
      usage: { input_tokens: 1, output_tokens: 1 },
    } as unknown as Anthropic.Message),
});

test("a summary whose every sentence cites what it restates is kept", async () => {
  const s = await summarize(
    F,
    [],
    reply(
      JSON.stringify({
        sentences: [{ text: "ESPN lists Carson Beck as out (back injury).", findingIds: ["F-a"] }],
      }),
    ),
  );
  assert.equal(s.writer, "model");
  assert.deepEqual(s.rejected, []);
});

test("uncited sentences, retracted findings, probabilities and hype fall back to the template", async () => {
  for (const sentences of [
    [{ text: "Carson Beck is out.", findingIds: ["F-z"] }],
    [{ text: "Lamar Jackson is available.", findingIds: ["F-c"] }],
    [{ text: "Carson Beck is out, a 60% hit to Arizona.", findingIds: ["F-a"] }],
    [{ text: "Huge news: Carson Beck is out.", findingIds: ["F-a"] }],
  ]) {
    const s = await summarize(F, [], reply(JSON.stringify({ sentences })));
    assert.equal(s.writer, "template");
    assert.ok(s.rejected.length > 0);
    assert.deepEqual(checkSummary(s.sentences, F), [], "the template always passes");
  }
});

test("the template names conflicts and leaves out retracted findings", async () => {
  const s = await summarize(
    F,
    [
      {
        keys: ["F-a", "F-b"],
        versions: [1, 1],
        playerId: "p",
        gameId: "g",
        status: "unresolved",
        preferred: null,
        why: "",
      },
    ],
    null,
  );
  assert.equal(s.writer, "template");
  assert.equal(s.sentences.length, 3);
  assert.match(s.sentences[2]?.text ?? "", /unresolved/);
  assert.ok(!s.sentences.some((x) => x.findingIds.includes("F-c")));
});

test("a game with no news gets an empty summary", async () => {
  const s = await summarize([], [], reply("{}"));
  assert.deepEqual(s.sentences, []);
});
