import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { statusLine } from "./deletion-core.ts";

const request = {
  status: "scheduled" as const,
  requestedAt: "2026-12-29T12:00:00Z",
  deletesAfter: "2027-01-12T12:00:00Z",
  waitingFor: [],
};

void describe("account deletion status", () => {
  void it("names the date, then what it waits for, then that it has begun", () => {
    assert.equal(
      statusLine(request, "en-US"),
      "Your account will be deleted after January 12, 2027.",
    );
    assert.match(
      statusLine({ ...request, waitingFor: [{ code: "funds", message: "Withdraw." }] }),
      /waiting for this/,
    );
    assert.equal(statusLine({ ...request, status: "running" }), "Your account is being deleted.");
  });
});
