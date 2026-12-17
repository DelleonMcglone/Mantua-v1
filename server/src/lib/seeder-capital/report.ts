/**
 * Seeder capital engine (D-189) — the capital report: utilization, market
 * volume, operating costs, realized P&L and liquidity efficiency, from the
 * commitment record and the receipt-verified fills table. Pure arithmetic
 * in `capitalReportFrom`; `readCapitalReport` reads the rows.
 */
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { marketFills } from "../../db/schema/markets.ts";
import { seederCapitalCommitments } from "../../db/schema/seeder-capital.ts";

export interface CommitmentFact {
  marketId: string;
  status: string;
  spentRaw: bigint | null;
  reservedRaw: bigint;
  returnedRaw: bigint | null;
  gasCostWei: bigint | null;
}

export interface CapitalReport {
  /** USDC committed and confirmed spent in the window. */
  deployedRaw: bigint;
  /** Still out: committed, not reclaimed (spent, or reserved if unmeasured). */
  outstandingRaw: bigint;
  /** outstanding / (balance + outstanding), 0–1; null without a balance. */
  utilization: number | null;
  /** User and agent swap volume on the seeded markets (market_fills). */
  volumeRaw: bigint;
  /** Gas burned by the seeder's transactions, native 18-decimal units. */
  operatingCostWei: bigint;
  /** Σ(returned − spent) over reclaimed markets. */
  realizedPnlRaw: bigint;
  /** Reclaimed markets whose returned amount could not be verified. */
  unmeasuredReclaims: number;
  /** volume / deployed; null when nothing was deployed. */
  liquidityEfficiency: number | null;
  markets: number;
}

export function capitalReportFrom(
  rows: readonly CommitmentFact[],
  volumeRaw: bigint,
  balanceRaw: bigint | null,
): CapitalReport {
  let deployed = 0n;
  let outstanding = 0n;
  let gas = 0n;
  let unmeasured = 0;
  const spentByMarket = new Map<string, bigint>();
  const returnedByMarket = new Map<string, bigint>();
  const reclaimedMarkets = new Set<string>();
  for (const r of rows) {
    const spent = r.spentRaw ?? 0n;
    if (r.status === "committed" || r.status === "reclaimed") deployed += spent;
    if (r.status === "committed") outstanding += r.spentRaw ?? r.reservedRaw;
    if (r.status === "unverified" || r.status === "reserved") outstanding += r.reservedRaw;
    gas += r.gasCostWei ?? 0n;
    if (r.status === "reclaimed") {
      reclaimedMarkets.add(r.marketId);
      spentByMarket.set(r.marketId, (spentByMarket.get(r.marketId) ?? 0n) + spent);
      if (r.returnedRaw === null) unmeasured += 1;
      else
        returnedByMarket.set(r.marketId, (returnedByMarket.get(r.marketId) ?? 0n) + r.returnedRaw);
    }
  }
  let pnl = 0n;
  for (const m of reclaimedMarkets) {
    if (!returnedByMarket.has(m)) continue;
    pnl += (returnedByMarket.get(m) ?? 0n) - (spentByMarket.get(m) ?? 0n);
  }
  const denom = balanceRaw === null ? null : balanceRaw + outstanding;
  return {
    deployedRaw: deployed,
    outstandingRaw: outstanding,
    utilization: denom === null || denom === 0n ? null : Number(outstanding) / Number(denom),
    volumeRaw,
    operatingCostWei: gas,
    realizedPnlRaw: pnl,
    unmeasuredReclaims: unmeasured,
    liquidityEfficiency: deployed === 0n ? null : Number(volumeRaw) / Number(deployed),
    markets: new Set(rows.map((r) => r.marketId)).size,
  };
}

export async function readCapitalReport(
  db: DB,
  chainId: number,
  since: Date,
  balanceRaw: bigint | null,
): Promise<CapitalReport> {
  const rows = await db
    .select()
    .from(seederCapitalCommitments)
    .where(
      and(
        eq(seederCapitalCommitments.chainId, chainId),
        gte(seederCapitalCommitments.reservedAt, since),
      ),
    );
  const facts: CommitmentFact[] = rows.map((r) => ({
    marketId: r.marketId,
    status: r.status,
    spentRaw: r.spentRaw == null ? null : BigInt(r.spentRaw),
    reservedRaw: BigInt(r.reservedRaw),
    returnedRaw: r.returnedRaw == null ? null : BigInt(r.returnedRaw),
    gasCostWei: r.gasCostWei == null ? null : BigInt(r.gasCostWei),
  }));
  const ids = [...new Set(facts.map((f) => f.marketId))];
  let volume = 0n;
  if (ids.length > 0) {
    const v = await db
      .select({ total: sql<string>`coalesce(sum(${marketFills.usdcRaw}::numeric), 0)::text` })
      .from(marketFills)
      .where(
        and(inArray(sql`lower(${marketFills.marketId})`, ids), gte(marketFills.createdAt, since)),
      );
    volume = BigInt((v.at(0)?.total ?? "0").split(".").at(0) ?? "0");
  }
  return capitalReportFrom(facts, volume, balanceRaw);
}
