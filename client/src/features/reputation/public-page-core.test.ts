import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { handleProblem } from "./public-page-core.ts";

void describe("handleProblem", () => {
  void it("mirrors the server's handle rule", () => {
    assert.equal(handleProblem("sideline_sage"), null);
    assert.equal(handleProblem("ab"), "At least 3 characters.");
    assert.equal(handleProblem("x".repeat(25)), "At most 24 characters.");
    assert.equal(handleProblem("Bad Name"), "Lower-case letters, digits and underscores only.");
  });
});
