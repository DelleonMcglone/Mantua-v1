/**
 * Key separation read-only check — `npm run markets:key-check -w @mantua/server`.
 * Shows the MarketStateRegistry's operator, pending operator and keeper,
 * the configured keeper key's ADDRESS (never the key) and the Circle
 * seeder, and what is left to do. Sends nothing. Exit 0 = both ready.
 */
import { privateKeyToAccount } from "viem/accounts";
import { env } from "../env.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import { circleCredentialsFor, getCircleClient } from "../lib/circle/client.ts";
import { REGISTRY_ABI } from "../lib/markets-contracts.ts";
import { getRpcClient } from "../lib/rpc-client.ts";
import { keyReadiness } from "../lib/sports/key-readiness.ts";
import { actingOperator } from "../lib/sports/operator-routing.ts";
import { DYNAMIC_MARKET_BY_CHAIN } from "../lib/v4-contracts.ts";

async function main(): Promise<number> {
  const dm = DYNAMIC_MARKET_BY_CHAIN[ARC_CHAIN_ID];
  if (!dm) throw new Error("no registry on Arc in this build");
  const rpc = getRpcClient(ARC_CHAIN_ID);
  const read = (functionName: "operator" | "pendingOperator" | "keeper") =>
    rpc.readContract({ address: dm.registry, abi: REGISTRY_ABI, functionName });
  const [operator, pending, keeper] = await Promise.all([
    read("operator"),
    read("pendingOperator"),
    read("keeper"),
  ]);
  // Review F-17 / re-check: with v3 the seat is held by OperatorRecovery,
  // and the acting operator is its primary.
  const acting = await actingOperator(rpc, dm);
  const keeperKey = env.KEEPER_PRIVATE_KEY
    ? privateKeyToAccount(env.KEEPER_PRIVATE_KEY as `0x${string}`).address
    : null;
  let seederCircleAddress: string | null = null;
  if (env.SEEDER_WALLET_ID) {
    const w = await (await getCircleClient("seeder"))
      .getWallet({ id: env.SEEDER_WALLET_ID })
      .catch(() => null);
    seederCircleAddress = w?.data?.wallet.address ?? null;
  }
  console.log("\nMarket key separation\n");
  console.log(`  Registry            ${dm.registry}`);
  console.log(`  operator            ${operator}`);
  if (acting !== operator) console.log(`  acting (primary)    ${acting}`);
  console.log(`  pending operator    ${pending}`);
  console.log(`  keeper              ${keeper}`);
  console.log(`  keeper key address  ${keeperKey ?? "(KEEPER_PRIVATE_KEY unset)"}`);
  console.log(`  Circle seeder       ${seederCircleAddress ?? env.SEEDER_ADDRESS ?? "(unset)"}`);
  const seederCreds = circleCredentialsFor("seeder");
  console.log(
    `  Circle credential   ${seederCreds === null ? "(none)" : seederCreds.isolated ? "the seeder's own entity" : "SHARED with customer wallets (review F-18, D-192.2)"}`,
  );
  const r = keyReadiness({
    keeperKey,
    seederAddress: env.SEEDER_ADDRESS ?? null,
    seederCircleAddress,
    registryKeeper: keeper,
    registryOperator: acting,
    registryPendingOperator: pending,
  });
  console.log(
    `\n  keeper ${r.keeperReady ? "✓ ready" : "✗ not yet"}, seeder ${r.seederReady ? "✓ ready" : "✗ not yet"}`,
  );
  for (const n of r.next) console.log(`  → ${n}`);
  console.log("");
  return r.keeperReady && r.seederReady ? 0 : 1;
}

main().then(
  (c) => process.exit(c),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
