/**
 * Track A2 — read-only reconciliation of market state, database vs chain.
 *
 *   npm run resolution:reconcile -w @mantua/server [-- days=30]
 *
 * Reads every Arc market that is not settled in the database, plus every
 * market touched in the last `days` (default 30), asks the factory for its
 * address and the market for its state, and prints the report as JSON.
 * Exits 1 when any serious finding exists (see lib/sports/reconcile.ts).
 * Writes nothing: the workflow runs it over a read-only connection.
 */
import { gte, ne, or, and, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { markets } from "../db/schema/index.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import { MARKET_ABI, MARKET_FACTORY_ABI, MARKETS_BY_CHAIN } from "../lib/markets-contracts.ts";
import { getRpcClient } from "../lib/rpc-client.ts";
import {
  CHAIN_STATES,
  reconcile,
  type MarketStateName,
  type ReconcileInput,
} from "../lib/sports/reconcile.ts";

const ZERO = "0x0000000000000000000000000000000000000000";
const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 10;

function arg(name: string): string | undefined {
  const hit = process.argv.slice(2).find((a) => a.startsWith(`${name}=`));
  return hit?.slice(name.length + 1);
}

async function main(): Promise<void> {
  const days = Number(arg("days") ?? 30);
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error("days must be 1 to 365");
  const deployment = MARKETS_BY_CHAIN[ARC_CHAIN_ID];
  if (!deployment) throw new Error("no markets deployment on Arc");
  const since = new Date(Date.now() - days * DAY_MS);

  const rows = await db
    .select({ marketId: markets.marketId, state: markets.state })
    .from(markets)
    .where(
      and(
        eq(markets.chainId, ARC_CHAIN_ID),
        or(ne(markets.state, "SETTLED"), gte(markets.updatedAt, since)),
      ),
    );

  const client = getRpcClient(ARC_CHAIN_ID);
  const inputs: ReconcileInput[] = [];
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    inputs.push(
      ...(await Promise.all(
        batch.map(async (r): Promise<ReconcileInput> => {
          const address = await client.readContract({
            address: deployment.factory,
            abi: MARKET_FACTORY_ABI,
            functionName: "marketOf",
            args: [r.marketId as `0x${string}`],
          });
          if (address === ZERO) return { marketId: r.marketId, dbState: r.state, chainState: null };
          const idx = await client.readContract({
            address,
            abi: MARKET_ABI,
            functionName: "state",
          });
          const chainState: MarketStateName = CHAIN_STATES[idx] ?? "OPEN";
          return { marketId: r.marketId, dbState: r.state, chainState };
        }),
      )),
    );
  }

  const report = reconcile(inputs);
  console.log(JSON.stringify({ chainId: ARC_CHAIN_ID, days, ...report }, null, 2));
  if (report.serious.length > 0) {
    console.error(
      `${String(report.serious.length)} serious finding(s): database and chain disagree.`,
    );
    process.exitCode = 1;
  }
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
