import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keyReadiness } from "./key-readiness.ts";

const DEPLOYER = "0x4EF85782DE0826BeaF9B40Cc534C9aAf849312C3";
const KEEPER = "0x1111111111111111111111111111111111111111";
const SEEDER = "0x2222222222222222222222222222222222222222";
const ZERO = "0x0000000000000000000000000000000000000000";
const base = {
  keeperKey: KEEPER,
  seederAddress: SEEDER,
  seederCircleAddress: SEEDER,
  registryKeeper: DEPLOYER,
  registryOperator: DEPLOYER,
  registryPendingOperator: ZERO,
};

void describe("key separation readiness", () => {
  void it("today: both roles still on the deployer, two operator calls to make", () => {
    const r = keyReadiness(base);
    assert.equal(r.keeperReady, false);
    assert.equal(r.seederReady, false);
    assert.match(r.next.join("\n"), /setKeeper\(0x1111/);
    assert.match(r.next.join("\n"), /proposeOperator\(0x2222/);
  });

  void it("after proposeOperator, the seeder still has to accept", () => {
    const r = keyReadiness({
      ...base,
      registryPendingOperator: SEEDER.toUpperCase().replace("0X", "0x"),
    });
    assert.match(r.next.join(), /accept-registry-operator/);
    assert.equal(r.seederReady, false);
  });

  void it("done: keeper and operator moved", () => {
    const r = keyReadiness({ ...base, registryKeeper: KEEPER, registryOperator: SEEDER });
    assert.deepEqual(r, { keeperReady: true, seederReady: true, next: [] });
  });

  void it("flags missing or mismatched configuration", () => {
    assert.match(keyReadiness({ ...base, keeperKey: null }).next.join(), /KEEPER_PRIVATE_KEY/);
    assert.match(
      keyReadiness({ ...base, seederCircleAddress: KEEPER }).next.join(),
      /not the Circle wallet/,
    );
  });
});
