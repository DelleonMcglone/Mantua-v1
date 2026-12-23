import assert from "node:assert/strict";
import { test } from "node:test";
import { analystFailure } from "./analyst-failure.ts";

const body = {
  type: "invalid_request_error",
  message: "Your credit balance is too low to access the Anthropic API. Private details",
};

test("separates the billing alert from the public analyst response", () => {
  const failure = Object.assign(new Error("private"), { status: 400, error: { error: body } });
  assert.deepEqual(analystFailure(failure), {
    code: "provider_credit_exhausted",
    message: "The analyst is temporarily unavailable. Please try again later.",
  });
});

test("other request failures and arbitrary strings cannot raise a billing alert", () => {
  for (const error of [
    null,
    body.message,
    new Error(body.message),
    { status: 429, error: { error: body } },
    { status: 400, error: { error: { ...body, message: "Invalid tool" } } },
    { status: 400, error: { error: { ...body, type: "other" } } },
  ]) {
    assert.equal(analystFailure(error).code, "unexpected");
  }
});
