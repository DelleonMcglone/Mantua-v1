/**
 * SEC-019 — the Info items fixed in code: paper amount precision and the
 * spoken cap raise. (The env-inlining, link and header items are client and
 * config tests: client/src/lib/vite-env-reads.test.ts, link-policy.test.ts,
 * server/src/lib/security/csp.test.ts; the profile cache header is in
 * routes/agents-public.test.ts.)
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { hasAtMostSixDecimals } = await import("../routes/paper.ts");
const { capRaiseAttested, messageAttestsCapRaise } = await import("./agent-wallet.ts");

void describe("SEC-019 — paper amounts are whole micro-units", () => {
  void it("accepts USDC amounts with up to six decimals", () => {
    for (const ok of [1, 25, 12.5, 0.000001, 999_999.999999, 0.1 + 0.2, 3.333333, 1_000_000]) {
      assert.equal(hasAtMostSixDecimals(ok), true, String(ok));
    }
  });

  void it("refuses sub-micro amounts and float noise beyond six decimals", () => {
    for (const bad of [0.0000001, 1.0000005, 12.3456789, 1e-9]) {
      assert.equal(hasAtMostSixDecimals(bad), false, String(bad));
    }
  });
});

void describe("SEC-019 — a spoken message never raises the cap", () => {
  const msg = "raise my daily cap to $500";

  void it("a typed message that states the amount still attests the raise", () => {
    assert.equal(messageAttestsCapRaise(msg, 500), true);
    assert.equal(capRaiseAttested(msg, 500, false), true);
  });

  void it("the same words spoken do not", () => {
    assert.equal(capRaiseAttested(msg, 500, true), false);
  });

  void it("a typed message without the amount does not", () => {
    assert.equal(capRaiseAttested("raise my cap please", 500, false), false);
  });
});
