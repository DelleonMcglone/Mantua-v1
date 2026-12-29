/**
 * What is still in the wallets a person can only reach through Mantua: the
 * wallet their login created and their agent's. Deleting the login or the
 * agent wallet's owner would strand it, so every read here throws when it
 * fails. The app's own balance reads report a failed read as zero, which is
 * right for a screen and wrong here.
 */
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { parseAbi } from "viem";
import type { DB } from "../../db/client.ts";
import { mantuaAuditLog } from "../../db/schema/safety.ts";
import { combos, markets, resolutions } from "../../db/schema/markets.ts";
import { getJobStatus } from "../agent-commerce.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import { getRpcClient } from "../rpc-client.ts";
import { getTokens } from "../tokens.ts";
import { tokenAmountUsdForToken } from "../usd-pricing.ts";
import { DUST_USD, type Holdings } from "./rules.ts";

type Address = `0x${string}`;
const ABI = parseAbi(["function balanceOf(address owner) view returns (uint256)"]);

/** The chain reads, as a seam for tests. Each throws when the chain cannot answer. */
export interface ChainReads {
  balanceOf: (token: Address, owner: Address) => Promise<bigint>;
  hasCode: (address: Address) => Promise<boolean>;
  jobStatus: (jobId: string) => Promise<string | undefined>;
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
  jobStatus: async (jobId) => (await getJobStatus(jobId)).status,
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

/** Reads in flight at once. The client packs them into a few multicalls. */
const CHUNK = 200;

/**
 * Outcome tokens that can still pay. The chain is asked about every market,
 * not only those with a trade on file: the agent's trades and tokens sent in
 * from outside leave no position row.
 */
async function openPositions(
  db: DB,
  wallets: readonly string[],
  reads: ChainReads,
): Promise<number> {
  // The latest result with a winner; 0 is YES. A void market pays both sides.
  const result = db
    .selectDistinctOn([resolutions.marketId], {
      marketId: resolutions.marketId,
      winner: resolutions.winningOutcomeIndex,
    })
    .from(resolutions)
    .where(isNotNull(resolutions.winningOutcomeIndex))
    .orderBy(resolutions.marketId, desc(resolutions.createdAt))
    .as("result");
  const rows = await db
    .select({
      state: markets.state,
      yes: markets.yesToken,
      no: markets.noToken,
      winner: result.winner,
    })
    .from(markets)
    .leftJoin(result, eq(result.marketId, markets.marketId))
    .where(eq(markets.chainId, ARC_CHAIN_ID));
  const tokens = new Set<string>();
  for (const m of rows) {
    // The losing side stays in the wallet and is worth nothing.
    const winner = m.state === "RESOLVED" || m.state === "SETTLED" ? m.winner : null;
    if (m.yes && (winner === null || winner === 0)) tokens.add(m.yes.toLowerCase());
    if (m.no && winner !== 0) tokens.add(m.no.toLowerCase());
  }
  // Combo tickets hold YES in a market of their own, shared by everyone with the same legs.
  // One lost ticket means the market lost, whatever the other tickets say.
  const tickets = await db
    .selectDistinct({ token: combos.yesToken, status: combos.status })
    .from(combos)
    .where(and(isNotNull(combos.yesToken), eq(combos.chainId, ARC_CHAIN_ID)));
  const lost = new Set(
    tickets.filter((t) => t.status === "dead" || t.status === "lost").map((t) => t.token),
  );
  for (const t of tickets) if (t.token && !lost.has(t.token)) tokens.add(t.token.toLowerCase());

  const pairs = [...tokens].flatMap((token) => wallets.map((wallet) => ({ token, wallet })));
  let open = 0;
  for (let i = 0; i < pairs.length; i += CHUNK) {
    const balances = await Promise.all(
      pairs.slice(i, i + CHUNK).map(({ token, wallet }) =>
        reads.balanceOf(token as Address, wallet as Address).catch(async (err: unknown) => {
          // A market from an earlier deployment has no contract to hold a position in.
          if (!(await reads.hasCode(token as Address))) return 0n;
          throw err;
        }),
      ),
    );
    open += balances.filter((raw) => raw > 0n).length;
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

/** A job is marked expired by the call that refunds it; one merely overdue still reads funded. */
const JOB_OVER = new Set<string | undefined>(["completed", "rejected", "expired"]);

/** Agent jobs these wallets paid into whose money can still come back. */
async function openJobs(db: DB, wallets: readonly string[], reads: ChainReads): Promise<number> {
  const rows = await db
    .selectDistinct({ jobId: sql<string | null>`${mantuaAuditLog.params}->>'jobId'` })
    .from(mantuaAuditLog)
    .where(
      and(
        eq(mantuaAuditLog.action, "agent_commerce"),
        sql`${mantuaAuditLog.params}->>'event' = 'fund_job'`,
        inArray(sql`lower(${mantuaAuditLog.walletAddress})`, [...wallets]),
      ),
    );
  let open = 0;
  for (const { jobId } of rows)
    if (jobId !== null && !JOB_OVER.has(await reads.jobStatus(jobId))) open += 1;
  return open;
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
  if (wallets.length === 0) return { fundsUsd: 0, openPositions: 0, openJobs: 0 };
  return {
    fundsUsd: await fundsUsd(wallets, reads),
    openPositions: (await openPositions(db, wallets, reads)) + (await openCombos(db, wallets)),
    openJobs: await openJobs(db, wallets, reads),
  };
}
