/**
 * Task 117 — the shape checker: required containers and numbers, per path.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { firstProblem } from "./shape-check.ts";

void describe("firstProblem", () => {
  void it("passes a value that has every required part", () => {
    const spec = {
      rows: "array",
      "rows[].price": "number",
      header: "object",
      "header.title": "string",
    } as const;
    const data = { rows: [{ price: 1 }, { price: 2 }], header: { title: "x" } };
    assert.equal(firstProblem(data, spec), null);
  });

  void it("names the first path that is missing or of the wrong type", () => {
    assert.equal(firstProblem({}, { rows: "array" }), "rows");
    assert.equal(firstProblem({ rows: "7-3" }, { rows: "array" }), "rows");
    assert.equal(
      firstProblem({ rows: [{ price: "1" }] }, { rows: "array", "rows[].price": "number" }),
      "rows[].price",
    );
    assert.equal(firstProblem({ a: { b: Number.NaN } }, { a: "object", "a.b": "number" }), "a.b");
    assert.equal(firstProblem(null, { rows: "array" }), "(result)");
    assert.equal(firstProblem("ok", {}), "(result)");
  });

  void it("lets ? be null and ?? be null or absent, and nothing else", () => {
    assert.equal(firstProblem({ fee: null }, { fee: "object?" }), null);
    assert.equal(firstProblem({}, { fee: "object?" }), "fee");
    assert.equal(firstProblem({}, { fee: "object??" }), null);
    assert.equal(firstProblem({ fee: 3 }, { fee: "object??" }), "fee");
    assert.equal(firstProblem({ gap: null }, { gap: "number?" }), null);
  });

  void it("skips what lies under an allowed null or absent parent", () => {
    const spec = {
      fill: "object??",
      "fill.usdc": "number",
      "legs[].contracts": "number?",
    } as const;
    assert.equal(firstProblem({}, spec), null);
    assert.equal(firstProblem({ fill: {} }, spec), "fill.usdc");
    assert.equal(firstProblem({ legs: [{ contracts: null }] }, spec), null);
    assert.equal(firstProblem({ legs: [{}] }, spec), "legs[].contracts");
  });

  void it("checks every element of nested lists", () => {
    const spec = { "qs[].findings": "array", "qs[].findings[].ok": "boolean" } as const;
    assert.equal(firstProblem({ qs: [{ findings: [{ ok: true }] }] }, spec), null);
    assert.equal(
      firstProblem({ qs: [{ findings: [{ ok: true }, {}] }] }, spec),
      "qs[].findings[].ok",
    );
    // A path reads into each element, so an element that is not an object fails it.
    assert.equal(firstProblem({ qs: [null] }, spec), "qs[].findings");
    assert.equal(firstProblem({ qs: [{ findings: [7] }] }, spec), "qs[].findings[].ok");
    // A list nothing reads into may hold anything.
    assert.equal(firstProblem({ notes: [null, 7] }, { notes: "array" }), null);
  });
});
