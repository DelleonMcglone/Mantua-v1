/** Purpose: tests for errorText — the cause chain reaches the printed text. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { errorText } from "./error-text.ts";

test("a plain error prints its message", () => {
  assert.equal(errorText(new Error("boom")), "boom");
});

test("a non-error prints as a string", () => {
  assert.equal(errorText("text"), "text");
  assert.equal(errorText(42), "42");
});

test("a wrapped database error prints the Postgres cause, code and detail", () => {
  const pg = Object.assign(new Error('relation "canonical_games" does not exist'), {
    code: "42P01",
    detail: "",
  });
  const wrapped = new Error("Failed query: insert into …", { cause: pg });
  assert.equal(
    errorText(wrapped),
    'Failed query: insert into …\n  caused by: relation "canonical_games" does not exist [42P01]',
  );
});

test("detail is shown when present", () => {
  const pg = Object.assign(new Error("duplicate key"), { code: "23505", detail: "Key (id)=(1)" });
  assert.equal(errorText(pg), "duplicate key [23505] (Key (id)=(1))");
});

test("the stack option prints the top error's stack only", () => {
  const inner = new Error("inner");
  const outer = new Error("outer", { cause: inner });
  const text = errorText(outer, { stack: true });
  assert.ok(text.startsWith("Error: outer\n"));
  assert.ok(text.endsWith("caused by: inner"));
});

test("a cause cycle stops at the depth limit", () => {
  const a = new Error("a");
  const b = new Error("b", { cause: a });
  (a as { cause?: unknown }).cause = b;
  const lines = errorText(a).split("\n");
  assert.equal(lines.length, 5);
});
