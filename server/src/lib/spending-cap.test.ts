import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  assertCapHeadroom,
  checkSpendingCap,
  guardSpend,
  makeReserveSpending,
  recordSpending,
  releaseSpendIntent,
  reserveSpendIntent,
  reservedSpend,
  reverseSpending,
  type SpendGuardIo,
} from "./spending-cap.ts";
import { PriceUnavailableError } from "./usd-pricing.ts";

const WALLET = "0xabc0000000000000000000000000000000000001";

/**
 * SC-2 — the money-moving sequence is: price the spend, reserve it (check
 * and ink in one step), issue the trade, give the reservation back if the
 * issue fails. These fakes log every call so each test asserts the exact
 * ordering and what happens when a step fails.
 */
function makeIo(overrides: Partial<SpendGuardIo> = {}): { io: SpendGuardIo; calls: string[] } {
  const calls: string[] = [];
  const io: SpendGuardIo = {
    reserve: (address, usd) => {
      calls.push(`reserve:${address}:${String(usd)}`);
      return overrides.reserve
        ? overrides.reserve(address, usd)
        : Promise.resolve({ address, usdAmount: usd, spendDate: "2026-12-23" });
    },
    release: (r) => {
      calls.push(`release:${r.address}:${String(r.usdAmount)}:${r.spendDate}`);
      return overrides.release ? overrides.release(r) : Promise.resolve();
    },
  };
  return { io, calls };
}

describe("guardSpend (SC-2 reserve, then issue)", () => {
  it("prices, then reserves, then issues, and keeps the reservation", async () => {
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
    assert.deepEqual(calls, [`reserve:${WALLET}:12.5`, "issue:12.5"]);
  });

  it("issues nothing when the reservation is refused or cannot be made", async () => {
    for (const message of ["spending_cap_exceeded", "timeout exceeded when trying to connect"]) {
      const { io, calls } = makeIo({ reserve: () => Promise.reject(new Error(message)) });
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
        new RegExp(message),
      );
      assert.deepEqual(calls, [`reserve:${WALLET}:50`], "no issuance and nothing to release");
    }
  });

  it("gives the exact reservation back, once, when issuance fails", async () => {
    for (const fail of [
      () => Promise.reject(new Error("upstream down")),
      () => {
        throw new Error("upstream down");
      },
    ]) {
      const { io, calls } = makeIo();
      await assert.rejects(
        guardSpend(() => Promise.resolve(5), WALLET, fail, io),
        /upstream down/,
      );
      assert.deepEqual(calls, [`reserve:${WALLET}:5`, `release:${WALLET}:5:2026-12-23`]);
    }
  });

  it("reports the issuance error, not the release error, and does not retry the release", async () => {
    const { io, calls } = makeIo({ release: () => Promise.reject(new Error("db down")) });
    await assert.rejects(
      guardSpend(
        () => Promise.resolve(5),
        WALLET,
        () => Promise.reject(new Error("upstream down")),
        io,
      ),
      /upstream down/,
    );
    assert.equal(calls.filter((c) => c.startsWith("release:")).length, 1);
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
    assert.deepEqual(calls, [], "no price, no reservation, no issue");
  });

  it("ten concurrent $400 requests against a $500 cap issue exactly one", async () => {
    // Issue is slow, as a real quote is: with a check-issue-record order all
    // ten would read the same total and pass. (Real locks: guard-spend-db.)
    let spent = 0;
    const io: SpendGuardIo = {
      reserve: async (address, usd) => {
        assertCapHeadroom(500, [spent], usd);
        spent += usd;
        return Promise.resolve({ address, usdAmount: usd, spendDate: "2026-12-23" });
      },
      release: (r) => {
        spent -= r.usdAmount;
        return Promise.resolve();
      },
    };
    let issued = 0;
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        guardSpend(
          () => Promise.resolve(400),
          WALLET,
          async () => {
            await new Promise((r) => setTimeout(r, 5));
            issued++;
          },
          io,
        ),
      ),
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(issued, 1);
    assert.equal(spent, 400);
  });

  it("a release needs a reservation this process made", async () => {
    // No database is reachable here: getting past the guard would fail with
    // a connection error, not this message.
    await assert.rejects(
      releaseSpendIntent({ address: WALLET, usdAmount: 400, spendDate: "2026-12-23" }),
      /not a live reservation/,
    );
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

  it("guardSpend reserves and issues nothing", async () => {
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
              return Promise.resolve("2026-12-23");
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
          return Promise.resolve("2026-12-23");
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
      await assert.rejects(reverseSpending(WALLET, junk(bad), "2026-12-23"), REFUSED);
      await assert.rejects(reserveSpendIntent(WALLET, junk(bad)), REFUSED);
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
      assert.deepEqual(calls, [`reserve:${WALLET}:${String(usd)}`, "issue"]);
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
          return Promise.resolve("2026-12-23");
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
