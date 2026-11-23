/**
 * Task 030 — the agent runtime with a scripted model: a run that reads a
 * source and returns findings, the run budget, refusals and malformed
 * output. No live model.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { runFindingsAgent } from "./agent/runtime.ts";
import { msg, scripted, text, toolUse } from "./agent-fake.ts";
import { fakeReaders, NOW } from "./research-fake.ts";

const SCOPE = { kind: "game" as const, gameIds: ["2026_12_WAS_ARI"], asOfMs: NOW };

test("a scripted run reads a source, returns findings, and records model and prompt version", async () => {
  const final = JSON.stringify({
    findings: [
      {
        claim: "ESPN lists Carson Beck as out.",
        type: "injury_status",
        citations: [{ recordId: "espn_site:injuries:PLACEHOLDER", excerpt: "x" }],
        retracts: null,
      },
    ],
  });
  const client = scripted([
    msg([toolUse("list_source_records", { sourceId: "espn_site", feed: "injuries" })], "tool_use"),
    msg([text(final)], "end_turn"),
  ]);
  const run = await runFindingsAgent(SCOPE, client, fakeReaders(), undefined, () => NOW);
  assert.equal(run.status, "ok");
  assert.equal(run.model, "claude-opus-5-5");
  assert.equal(run.promptVersion, "research-findings/2");
  assert.equal(run.usage.toolCalls, 1);
  assert.ok(
    [...run.retrieved.values()].every(
      (r) => r.hints.teams.includes("ARI") || r.hints.teams.includes("WAS"),
    ),
  );
  assert.equal(client.calls[0]?.model, "claude-opus-5-5");
  assert.deepEqual(client.calls[0]?.thinking, { type: "adaptive" });
});

test("budgets, refusals and malformed output end the run with no findings", async () => {
  const loop = Array.from({ length: 30 }, (_, i) =>
    msg([toolUse("get_mantua_game", { gameId: "2026_12_WAS_ARI" }, `t${String(i)}`)], "tool_use"),
  );
  const over = await runFindingsAgent(
    SCOPE,
    scripted(loop),
    fakeReaders(),
    { toolCalls: 3, tokens: 1e9, wallMs: 1e9 },
    () => NOW,
  );
  assert.equal(over.status, "budget_exceeded");
  assert.equal(over.output, null);
  const tokens = await runFindingsAgent(
    SCOPE,
    scripted(loop),
    fakeReaders(),
    { toolCalls: 99, tokens: 200, wallMs: 1e9 },
    () => NOW,
  );
  assert.equal(tokens.status, "budget_exceeded");
  assert.equal(
    (
      await runFindingsAgent(
        SCOPE,
        scripted([msg([], "refusal")]),
        fakeReaders(),
        undefined,
        () => NOW,
      )
    ).status,
    "refused",
  );
  const bad = await runFindingsAgent(
    SCOPE,
    scripted([msg([text('{"findings":[{"claim":"x"}]}')], "end_turn")]),
    fakeReaders(),
    undefined,
    () => NOW,
  );
  assert.equal(bad.status, "invalid_output");
});
