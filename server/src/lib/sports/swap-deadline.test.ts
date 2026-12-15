/**
 * SEC-016 — the signed deadline on market swaps.
 *
 * PoolSwapTest has no deadline, so the builder sends one to the Dynamic
 * Market Hook as hookData (one abi-encoded uint256). These tests pin the
 * encoding the hook decodes (contracts/src/hooks/dynamic-market/
 * DynamicMarketHook.sol `_checkDeadline`), that every built market swap
 * carries it, that the C-024 release decoder still reads the calldata, and
 * that an on-chain `SwapExpired` revert is named for the trader.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BaseError,
  decodeAbiParameters,
  decodeFunctionData,
  encodeErrorResult,
  type Hex,
} from "viem";
import { buildPoolSwapTestCalldata, swapDeadlineHookData } from "../v4-onchain-swap.ts";
import { DYNAMIC_MARKET_BY_CHAIN, POOL_SWAP_TEST_ABI } from "../v4-contracts.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import { MARKET_SWAP_DEADLINE_SECONDS } from "./market-trade-build.ts";
import { decodeRevertedBuyAmountIn } from "./market-trade-revert.ts";
import {
  MARKET_HOOK_TRADE_ERRORS_ABI,
  decodeMarketHookRevert,
  marketHookRevertResponse,
} from "./market-hook-errors.ts";

const USDC = "0x3600000000000000000000000000000000000000" as const;
const YES = "0x00000000000000000000000000000000000000e2" as const;
const hook = DYNAMIC_MARKET_BY_CHAIN[ARC_CHAIN_ID]?.hook;

/** A viem-shaped revert carrying raw revert data, as the RPC client throws. */
class RevertWithData extends BaseError {
  readonly data: Hex;
  constructor(data: Hex) {
    super("execution reverted");
    this.data = data;
  }
}

function poolKey() {
  assert.ok(hook, "Arc has a Dynamic Market Hook deployment");
  return { currency0: YES, currency1: USDC, fee: 0x800000, tickSpacing: 60, hooks: hook };
}

void describe("SEC-016 — swap deadline in hookData", () => {
  void it("encodes the deadline as exactly one uint256, the shape the hook decodes", () => {
    const data = swapDeadlineHookData(1_700_000_600n);
    assert.equal((data.length - 2) / 2, 32, "32 bytes: anything else reverts InvalidHookData");
    const [decoded] = decodeAbiParameters([{ type: "uint256" }], data);
    assert.equal(decoded, 1_700_000_600n);
    assert.equal(swapDeadlineHookData(undefined), "0x", "no deadline: empty hookData");
    assert.throws(() => swapDeadlineHookData(0n), /positive/);
  });

  void it("puts the deadline into the PoolSwapTest calldata", () => {
    const built = buildPoolSwapTestCalldata({
      poolKey: poolKey(),
      zeroForOne: false,
      amountInRaw: 5_000_000n,
      chainId: ARC_CHAIN_ID,
      sqrtPriceLimitX96: 79_228_162_514_264_337_593_543_950_336n,
      deadline: 1_700_000_600n,
    });
    const { args } = decodeFunctionData({ abi: POOL_SWAP_TEST_ABI, data: built.data });
    const [deadline] = decodeAbiParameters([{ type: "uint256" }], args[3]);
    assert.equal(deadline, 1_700_000_600n);
  });

  void it("the C-024 release decoder still reads a buy that carries a deadline", () => {
    const built = buildPoolSwapTestCalldata({
      poolKey: poolKey(),
      zeroForOne: false, // USDC (token1) in: a buy
      amountInRaw: 5_000_000n,
      chainId: ARC_CHAIN_ID,
      sqrtPriceLimitX96: 79_228_162_514_264_337_593_543_950_336n,
      deadline: 1_700_000_600n,
    });
    assert.equal(decodeRevertedBuyAmountIn(built.data, USDC), 5_000_000n);
  });

  void it("a built swap stays executable for ten minutes", () => {
    assert.equal(MARKET_SWAP_DEADLINE_SECONDS, 600);
  });

  void it("names an on-chain SwapExpired revert for the trader", () => {
    const reason: Hex = encodeErrorResult({
      abi: MARKET_HOOK_TRADE_ERRORS_ABI,
      errorName: "SwapExpired",
      args: [1_700_000_600n, 1_700_000_601n],
    });
    const err = decodeMarketHookRevert(new RevertWithData(reason));
    assert.ok(err, "decoded");
    assert.equal(err.reason, "expired");
    assert.match(err.message, /deadline passed/);
    const res = marketHookRevertResponse(err);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, "SWAP_EXPIRED");
  });
});
