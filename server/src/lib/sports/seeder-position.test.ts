/** Review F-7 — "funded" reads the seeder router's own position. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { keccak256, encodePacked } from "viem";
import { positionKey, SEED_SALT, SEED_TICK } from "./seeder-position.ts";

void describe("review F-7 — the seeder's position key", () => {
  void it("is v4's Position.calculatePositionKey for the router's full-range seed", () => {
    const router = "0xcC4eaF450b19De4D68c8f88Aae7768598fED05A3";
    const expected = keccak256(
      encodePacked(
        ["address", "int24", "int24", "bytes32"],
        [router, -SEED_TICK, SEED_TICK, SEED_SALT],
      ),
    );
    assert.equal(positionKey(router, -SEED_TICK, SEED_TICK), expected);
    // Someone else's position never shares the key.
    assert.notEqual(
      positionKey("0x000000000000000000000000000000000000dEaD", -SEED_TICK, SEED_TICK),
      expected,
    );
  });
});
