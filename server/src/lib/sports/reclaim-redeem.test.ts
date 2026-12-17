/** Review N1 — a losing side's redeem revert is recognised by name. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  toFunctionSelector,
} from "viem";
import { MARKET_ABI } from "../markets-contracts.ts";

process.env.NODE_ENV ??= "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "x";
process.env.PRIVY_APP_SECRET ??= "x";
const { isNothingToRedeem } = await import("./markets-onchain.ts");

function revert(signature: string) {
  const data = toFunctionSelector(signature);
  const cause = new ContractFunctionRevertedError({
    abi: MARKET_ABI,
    data,
    functionName: "redeem",
  });
  return new ContractFunctionExecutionError(cause, { abi: MARKET_ABI, functionName: "redeem" });
}

void describe("review N1 — isNothingToRedeem", () => {
  void it("recognises the decoded NothingToRedeem revert", () => {
    assert.equal(isNothingToRedeem(revert("NothingToRedeem()")), true);
  });
  void it("does not swallow another revert or a transport error", () => {
    assert.equal(isNothingToRedeem(revert("NotRedeemable()")), false);
    assert.equal(isNothingToRedeem(new Error("fetch failed")), false);
    assert.equal(isNothingToRedeem("NothingToRedeem"), false);
  });
});
