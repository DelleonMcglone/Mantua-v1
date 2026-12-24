import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  assertCapHeadroom,
  checkSpendingCap,
  guardSpend,
  makeReserveSpending,
  recordSpending,
  reservedSpend,
  reverseSpending,
  type SpendGuardIo,
} from "./spending-cap.ts";
import { PriceUnavailableError } from "./usd-pricing.ts";

const WALLET = "0xabc0000000000000000000000000000000000001";

/**
 * C-019 — the money-moving sequence is: price the spend, check the cap,
 * issue the trade, record the intent. These fakes log every call so each
 * test asserts the exact ordering and what happens when a step fails.
 */
function makeIo(overrides: Partial<SpendGuardIo> = {}): { io: SpendGuardIo; calls: string[] } {
  const calls: string[] = [];
  const io: SpendGuardIo = {
    check: (address, usd) => {
      calls.push(`check:${address}:${String(usd)}`);
      return overrides.check ? overrides.check(address, usd) : Promise.resolve();
    },
    record: (address, usd) => {
      calls.push(`record:${address}:${String(usd)}`);
      return overrides.record ? overrides.record(address, usd) : Promise.resolve();
    },
  };
  return { io, calls };
}

describe("guardSpend (C-019 calldata cap sequence)", () => {
  it("prices, then checks, then issues, then records — in that order", async () => {
    const { io, calls } = makeIo();
    const issued = await guardSpend(
      () => Promise.resolve(12.5),
      WALLET,
      (usd) => {
        calls.push(`issue:${String(usd)}`);
        return Promise.resolve("calldata");
      },
      io,
    );
    assert.equal(issued, "calldata");
    assert.deepEqual(calls, [`check:${WALLET}:12.5`, "issue:12.5", `record:${WALLET}:12.5`]);
  });

  it("issues nothing when the cap check rejects (SafetyError path)", async () => {
    const { io, calls } = makeIo({
      check: () => {
        throw new Error("spending_cap_exceeded");
      },
    });
    await assert.rejects(
      guardSpend(
        () => Promise.resolve(50),
        WALLET,
        () => {
          calls.push("issue");
          return Promise.resolve("calldata");
        },
        io,
      ),
      /spending_cap_exceeded/,
    );
    assert.deepEqual(calls, [`check:${WALLET}:50`], "no issuance, no ledger ink after a cap block");
  });

  it("records nothing when issuance fails (no ink for undelivered calldata)", async () => {
    const { io, calls } = makeIo();
    await assert.rejects(
      guardSpend(
        () => Promise.resolve(5),
        WALLET,
        () => {
          calls.push("issue");
          return Promise.reject(new Error("upstream down"));
        },
        io,
      ),
      /upstream down/,
    );
    assert.deepEqual(
      calls,
      [`check:${WALLET}:5`, "issue"],
      "record must not run after a failed issue",
    );
  });

  it("touches nothing when pricing itself fails (the fail-closed seam)", async () => {
    const { io, calls } = makeIo();
    await assert.rejects(
      guardSpend(
        () => Promise.reject(new PriceUnavailableError("WETH")),
        WALLET,
        () => {
          calls.push("issue");
          return Promise.resolve("calldata");
        },
        io,
      ),
      /No USD price available for WETH/,
    );
    assert.deepEqual(calls, [], "no price, no check, no issue, no record");
  });
});

/**
 * Every comparison with NaN is false, so `usdAmount < 0` and
 * `spent + usdAmount > cap` both let NaN through, and Postgres stores NaN in
 * a numeric column. Each entry point must refuse an amount that is not a
 * finite, non-negative number before it checks, issues or writes anything.
 * (The cap and stored-spend cases need a database: spending-cap-db.test.ts.)
 */
describe("spending cap: amounts that are not valid numbers", () => {
  const INVALID: unknown[] = [NaN, Infinity, -Infinity, -1, -0.01, "5", null, undefined, {}, 5n];
  const junk = (v: unknown) => v as number;
  const REFUSED = /usdAmount must be a finite non-negative number/;

  it("guardSpend checks, issues and records nothing", async () => {
    for (const bad of INVALID) {
      const { io, calls } = makeIo();
      await assert.rejects(
        guardSpend(
          () => Promise.resolve(junk(bad)),
          WALLET,
          () => {
            calls.push("issue");
            return Promise.resolve("calldata");
          },
          io,
        ),
        REFUSED,
      );
      assert.deepEqual(calls, [], `value of type ${typeof bad}`);
    }
  });

  it("reservedSpend reserves nothing and never runs the spend", async () => {
    for (const bad of INVALID) {
      const calls: string[] = [];
      await assert.rejects(
        reservedSpend(
          WALLET,
          junk(bad),
          () => {
            calls.push("run");
            return Promise.resolve("sent");
          },
          { finalizerSettles: false },
          {
            reserve: () => {
              calls.push("reserve");
              return Promise.resolve();
            },
            reverse: () => {
              calls.push("reverse");
              return Promise.resolve();
            },
          },
        ),
        REFUSED,
      );
      assert.deepEqual(calls, [], `value of type ${typeof bad}`);
    }
  });

  it("a reservation takes no lock, runs no check and writes no record", async () => {
    for (const bad of INVALID) {
      const calls: string[] = [];
      const reserve = makeReserveSpending({
        lockKey: (a) => {
          calls.push("lockKey");
          return Promise.resolve(a);
        },
        withLock: (_key, fn) => {
          calls.push("lock");
          return fn();
        },
        check: () => {
          calls.push("check");
          return Promise.resolve();
        },
        record: () => {
          calls.push("record");
          return Promise.resolve();
        },
      });
      await assert.rejects(reserve(WALLET, junk(bad)), REFUSED);
      assert.deepEqual(calls, [], `value of type ${typeof bad}`);
    }
  });

  it("the check, the record and the reversal refuse before reading or writing", async () => {
    // No database is reachable in this test: a call that got past the
    // validation would fail with a connection error, not this message.
    for (const bad of INVALID) {
      await assert.rejects(checkSpendingCap(WALLET, junk(bad)), REFUSED);
      await assert.rejects(recordSpending(WALLET, junk(bad)), REFUSED);
      await assert.rejects(reverseSpending(WALLET, junk(bad)), REFUSED);
    }
  });

  it("valid amounts, including zero, still run the full sequence", async () => {
    for (const usd of [0, 0.01, 12.5, 50_000]) {
      const { io, calls } = makeIo();
      await guardSpend(
        () => Promise.resolve(usd),
        WALLET,
        () => {
          calls.push("issue");
          return Promise.resolve("calldata");
        },
        io,
      );
      assert.deepEqual(calls, [
        `check:${WALLET}:${String(usd)}`,
        "issue",
        `record:${WALLET}:${String(usd)}`,
      ]);
      const order: string[] = [];
      const reserve = makeReserveSpending({
        lockKey: (a) => Promise.resolve(a),
        withLock: (_key, fn) => fn(),
        check: () => {
          order.push("check");
          return Promise.resolve();
        },
        record: () => {
          order.push("record");
          return Promise.resolve();
        },
      });
      await reserve(WALLET, usd);
      assert.deepEqual(order, ["check", "record"]);
    }
  });
});

/**
 * The comparison behind `checkSpendingCap`. Before the fix a cap or a
 * recorded spend of NaN made `spent + usdAmount > cap` false, so every
 * amount up to the hard ceiling passed.
 */
describe("spending cap: a cap or recorded spend that cannot be verified", () => {
  const junk = (v: unknown) => v as number;
  const unavailable = (e: Error & { code?: string; details?: { reason?: string } }) =>
    e.code === "spending_cap_exceeded" && e.details?.reason === "cap_unavailable";

  it("refuses every amount when the cap is not a valid amount", () => {
    for (const cap of [NaN, Infinity, -Infinity, -5, "500", null, undefined]) {
      for (const usd of [0, 1, 499, 50_000]) {
        assert.throws(() => {
          assertCapHeadroom(junk(cap), [0], usd);
        }, unavailable);
      }
    }
  });

  it("refuses every amount when any wallet's recorded spend is not a valid amount", () => {
    for (const spends of [
      [NaN],
      [Infinity],
      [-10],
      [0, NaN],
      [40, NaN, 10],
      [50, -10],
      [junk("40")],
      [junk(null)],
    ]) {
      for (const usd of [0, 1, 499]) {
        assert.throws(() => {
          assertCapHeadroom(500, spends, usd);
        }, unavailable);
      }
    }
  });

  it("refuses an invalid amount before comparing", () => {
    for (const usd of [NaN, Infinity, -1]) {
      assert.throws(() => {
        assertCapHeadroom(500, [0], usd);
      }, /finite non-negative/);
    }
  });

  it("compares valid figures exactly as before", () => {
    assertCapHeadroom(500, [], 500);
    assertCapHeadroom(500, [0], 500);
    assertCapHeadroom(500, [15.25], 484.75);
    assertCapHeadroom(100, [30, 40], 30);
    assertCapHeadroom(0, [0], 0);
    assert.throws(() => {
      assertCapHeadroom(500, [0], 500.01);
    }, /Daily cap \$500 would be exceeded \(\$0 already spent today, \+\$500\.01\)/);
    assert.throws(() => {
      assertCapHeadroom(100, [30, 40], 30.01);
    }, /\$70 already spent today/);
    assert.throws(
      () => {
        assertCapHeadroom(0, [0], 0.01);
      },
      (e: Error & { details?: Record<string, unknown> }) =>
        e.details?.cap === 0 && e.details.spent === 0 && e.details.usdAmount === 0.01,
    );
  });
});
