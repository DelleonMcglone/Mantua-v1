import { encodeEventTopics, parseAbi, toHex, type Log } from "viem";

/**
 * Test fixture (not shipped behaviour): the ERC-20 Transfer logs a market
 * swap's receipt carries, so route tests exercise the receipt-derived
 * amounts in `/api/markets/fills` and `/api/combos/fills` (SEC-001).
 */

const TRANSFER_ABI = parseAbi([
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

/** The pool manager stand-in on the other side of every transfer. */
export const FIXTURE_POOL = "0x00000000000000000000000000000000000000bb" as const;

export function transferLog(
  token: `0x${string}`,
  from: `0x${string}`,
  to: `0x${string}`,
  value: bigint,
): Log {
  const topics = encodeEventTopics({
    abi: TRANSFER_ABI,
    eventName: "Transfer",
    args: { from, to },
  });
  return {
    address: token,
    topics,
    data: toHex(value, { size: 32 }),
    blockNumber: 1n,
    transactionHash: "0x1",
    transactionIndex: 0,
    blockHash: "0x2",
    logIndex: 0,
    removed: false,
  } as unknown as Log;
}

/** A buy (USDC out of the wallet, YES in) or a sell (YES out, USDC in). */
export function swapLogs(a: {
  yesToken: `0x${string}`;
  usdc: `0x${string}`;
  wallet: `0x${string}`;
  direction: "buy" | "sell";
  tokensRaw: bigint;
  usdcRaw: bigint;
}): Log[] {
  return a.direction === "buy"
    ? [
        transferLog(a.usdc, a.wallet, FIXTURE_POOL, a.usdcRaw),
        transferLog(a.yesToken, FIXTURE_POOL, a.wallet, a.tokensRaw),
      ]
    : [
        transferLog(a.yesToken, a.wallet, FIXTURE_POOL, a.tokensRaw),
        transferLog(a.usdc, FIXTURE_POOL, a.wallet, a.usdcRaw),
      ];
}
