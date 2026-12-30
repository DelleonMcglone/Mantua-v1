/** B4: how an earlier answer's line on actions is told to the model again. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTION_TIMED_OUT } from "../agent-infra/tool-loop.ts";
import { actionsLine, toldAnswer } from "./actions-line.ts";

const told = (tool: string, data: unknown) =>
  toldAnswer(`Fine.\n\n${actionsLine([{ resultId: "R2", tool, data, input: {} }]) ?? ""}`);

void test("the model is told what was asked for, never how it ended", () => {
  const ends = [
    { confirmIn: "/ops/preview?id=pv-1" },
    { refused: "no such game" },
    { error: "no book" },
    { error: ACTION_TIMED_OUT },
  ];
  for (const [tool, name] of [
    ["open_decision", "decision"],
    ["create_preview", "trade preview"],
  ] as const)
    for (const data of ends)
      assert.equal(
        told(tool, data),
        `Fine.\n\nActions asked for in that request: ${name} (R2). The user's screen says how each ended.`,
      );
});

void test("two actions in one line, and an answer with no line is as it was", () => {
  const input = { kind: "preview" };
  const line = actionsLine([
    { resultId: "R1", tool: "decision_step", data: { openIn: "/ops/flow?d=D-1" }, input },
    { resultId: "R2", tool: "open_decision", data: { refused: "x" }, input: {} },
  ]);
  assert.match(
    toldAnswer(`Fine.\n\n${line ?? ""}`),
    /request: decision step "preview", which makes a trade preview \(R1\); decision \(R2\)\. The user/,
  );
  assert.equal(toldAnswer("An order reported an error."), "An order reported an error.");
});
