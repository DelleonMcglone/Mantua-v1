import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emailsOf, walletsOf } from "./login.ts";
import { blockersFor, type Standing } from "./rules.ts";

const clear: Standing = {
  holdings: { fundsUsd: 0, openPositions: 0, openJobs: 0 },
  pendingExecutions: 0,
  institutionMember: false,
  unreadNetwork: false,
  underReview: false,
};

void describe("account deletion rules", () => {
  void it("lets an empty account go, dust and all", () => {
    assert.deepEqual(blockersFor(clear), []);
    assert.deepEqual(
      blockersFor({ ...clear, holdings: { fundsUsd: 0.1, openPositions: 0, openJobs: 0 } }),
      [],
    );
  });
  void it("stops for each thing the person would lose or escape", () => {
    assert.deepEqual(
      blockersFor({
        holdings: { fundsUsd: 0.11, openPositions: 1, openJobs: 1 },
        pendingExecutions: 1,
        institutionMember: true,
        unreadNetwork: true,
        underReview: true,
      }),
      ["review", "institution", "old_wallet", "funds", "positions", "jobs", "pending"],
    );
  });
  void it("never reads an unknown balance as empty", () => {
    assert.deepEqual(blockersFor({ ...clear, holdings: null }), ["unreadable"]);
  });
  void it("separates the wallets only the login can open from the person's own", () => {
    const own = `0x${"A".repeat(40)}`;
    const outside = `0x${"b".repeat(40)}`;
    const accounts = [
      { type: "wallet", address: own, connector_type: "embedded" },
      { type: "wallet", address: outside, connector_type: "injected" },
      { type: "wallet", address: "not-an-evm-address", connector_type: "embedded" },
      { type: "email", address: "Me@Example.test" },
      { type: "google_oauth", email: "me@example.test" },
    ];
    assert.deepEqual(walletsOf(accounts), {
      all: [own.toLowerCase(), outside],
      own: [own.toLowerCase()],
    });
    assert.deepEqual(emailsOf(accounts), ["me@example.test"]);
  });
});
