/**
 * What is still in the wallets a person can only reach through Mantua: the
 * wallet their login created and their agent's. Deleting the login or the
 * agent wallet's owner would strand it, so every read here throws when it
 * fails. The app's own balance reads report a failed read as zero, which is
 * right for a screen and wrong here.
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { parseAbi } from "viem";
import type { DB } from "../../db/client.ts";
import { combos, marketFills, marketPositions, markets } from "../../db/schema/markets.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import { getRpcClient } from "../rpc-client.ts";
import { getTokens } from "../tokens.ts";
import { tokenAmountUsdForToken } from "../usd-pricing.ts";
import { DUST_USD, type Holdings } from "./rules.ts";

type Address = `0x${string}`;
const ABI = parseAbi(["function balanceOf(address owner) view returns (uint256)"]);

/** The two chain reads, as a seam for tests. Both throw when the chain cannot answer. */
export interface ChainReads {
  balanceOf: (token: Address, owner: Address) => Promise<bigint>;
  hasCode: (address: Address) => Promise<boolean>;
}

const chain: ChainReads = {
  balanceOf: (address, owner) =>
    getRpcClient(ARC_CHAIN_ID).readContract({
      address,
      abi: ABI,
      functionName: "balanceOf",
      args: [owner],
    }),
  hasCode: async (address) => {
    const code = await getRpcClient(ARC_CHAIN_ID).getCode({ address });
    return code !== undefined && code !== "0x";
  },
};

async function fundsUsd(wallets: readonly string[], reads: ChainReads): Promise<number> {
  let total = 0;
  for (const [symbol, token] of Object.entries(getTokens(ARC_CHAIN_ID))) {
    for (const wallet of wallets) {
      const raw = await reads.balanceOf(token.address, wallet as Address);
      if (raw === 0n) continue;
      const usd =
        symbol === "USDC"
          ? Number(raw) / 10 ** token.decimals
          : await tokenAmountUsdForToken(token, raw);
      // A balance with no price still counts as funds.
      total += usd > 0 ? usd : DUST_USD * 2;
    }
  }
  return total;
}

async function openPositions(
  db: DB,
  wallets: readonly string[],
  reads: ChainReads,
): Promise<number> {
  const traded = await db
    .select({ marketId: marketFills.marketId, wallet: sql<string>`lower(${marketFills.address})` })
    .from(marketFills)
    .where(inArray(sql`lower(${marketFills.address})`, [...wallets]));
  const held = await db
    .select({
      marketId: marketPositions.marketId,
      wallet: sql<string>`lower(${marketPositions.walletAddress})`,
      side: marketPositions.side,
      settlementPrice: marketPositions.settlementPrice,
    })
    .from(marketPositions)
    .where(inArray(sql`lower(${marketPositions.walletAddress})`, [...wallets]));
  // Settled at zero: the tokens are still in the wallet and worth nothing.
  const worthless = new Set(
    held
      .filter((p) => p.settlementPrice !== null && Number(p.settlementPrice) === 0)
      .map((p) => `${p.marketId}:${p.wallet}:${p.side}`),
  );
  const pairs = new Map([...traded, ...held].map((r) => [`${r.marketId}:${r.wallet}`, r] as const));
  if (pairs.size === 0) return 0;
  const tokens = new Map(
    (
      await db
        .select({ id: markets.marketId, yes: markets.yesToken, no: markets.noToken })
        .from(markets)
        .where(
          and(
            inArray(markets.marketId, [...new Set([...pairs.values()].map((p) => p.marketId))]),
            eq(markets.chainId, ARC_CHAIN_ID),
          ),
        )
    ).map((m) => [m.id, m]),
  );
  let open = 0;
  for (const { marketId, wallet } of pairs.values()) {
    const market = tokens.get(marketId);
    for (const side of ["yes", "no"] as const) {
      const token = market?.[side];
      if (!token || worthless.has(`${marketId}:${wallet}:${side}`)) continue;
      const raw = await reads
        .balanceOf(token as Address, wallet as Address)
        .catch(async (err: unknown) => {
          // A market from an earlier deployment has no contract to hold a position in.
          if (!(await reads.hasCode(token as Address))) return 0n;
          throw err;
        });
      if (raw > 0n) open += 1;
    }
  }
  return open;
}

/** Combo tickets that are live, or have paid out and were not collected. */
async function openCombos(db: DB, wallets: readonly string[]): Promise<number> {
  const rows = await db
    .select({ id: combos.id })
    .from(combos)
    .where(
      and(
        inArray(sql`lower(${combos.walletAddress})`, [...wallets]),
        inArray(combos.status, ["open", "won", "void"]),
        isNull(combos.redeemedAt),
      ),
    );
  return rows.length;
}

/**
 * @param wallets lower-case addresses of the login's own wallets and the agent's
 * @throws when the chain or the database cannot answer
 */
export async function readHoldings(
  db: DB,
  wallets: readonly string[],
  reads: ChainReads = chain,
): Promise<Holdings> {
  if (wallets.length === 0) return { fundsUsd: 0, openPositions: 0 };
  return {
    fundsUsd: await fundsUsd(wallets, reads),
    openPositions: (await openPositions(db, wallets, reads)) + (await openCombos(db, wallets)),
  };
}
