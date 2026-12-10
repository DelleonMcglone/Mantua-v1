/**
 * Task 115 — the per-instance memo of a season's rows: reuse inside the
 * TTL, a failed read is not kept, and a stale failure never evicts a
 * fresh entry.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { makeSeasonCache } from "./season-cache.ts";
import type { SeasonRows } from "./season-analysis.ts";

const ROWS: SeasonRows = { events: [], lines: {}, scoringPlays: {}, standings: [], ledger: [] };

void describe("makeSeasonCache", () => {
  void it("reuses one read inside the TTL and reads again after it", async () => {
    let reads = 0;
    const get = makeSeasonCache(() => {
      reads += 1;
      return Promise.resolve(ROWS);
    }, 1000);
    await get(2026, 0);
    await get(2026, 999);
    assert.equal(reads, 1);
    await get(2026, 1000);
    assert.equal(reads, 2);
  });

  void it("drops a failed read, but a stale failure never evicts the fresh entry", async () => {
    let fail: (e: Error) => void = () => undefined;
    let n = 0;
    const get = makeSeasonCache(() => {
      n += 1;
      return n === 1
        ? new Promise<SeasonRows>((_, reject) => {
            fail = reject;
          })
        : Promise.resolve(ROWS);
    }, 1000);
    const stale = get(2026, 0);
    const fresh = get(2026, 5000);
    fail(new Error("db down"));
    await assert.rejects(stale);
    await fresh;
    await get(2026, 5500);
    assert.equal(n, 2);
    const again = makeSeasonCache(() => Promise.reject(new Error("down")), 1000);
    await assert.rejects(again(2026, 0));
  });
});
