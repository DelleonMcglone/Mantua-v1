/**
 * D-187 read-only check — `npm run resolution:circle-signer-check -w @mantua/server`.
 *
 * Reports whether the Circle settlement wallet can settle (wallet id and
 * address configured, the address is Circle's, and `Resolver.signer()` is
 * that address), and how long recent Circle contract executions on Arc
 * took from create to first confirmation (the per-call wait the sweep
 * pays). Sends nothing, signs nothing, prints no secret.
 *
 * Exit 0 = Circle can settle now; 1 = not yet (the problems are listed).
 */
import { parseAbi } from "viem";
import { env } from "../env.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import { circleCredentialsFor, getCircleClient } from "../lib/circle/client.ts";
import { MARKETS_BY_CHAIN } from "../lib/markets-contracts.ts";
import { getRpcClient } from "../lib/rpc-client.ts";
import { confirmLatency, signerReadiness } from "../lib/sports/circle-resolution-signer.ts";

const ROLE_ABI = parseAbi([
  "function signer() view returns (address)",
  "function operator() view returns (address)",
]);

async function main(): Promise<number> {
  const resolver = MARKETS_BY_CHAIN[ARC_CHAIN_ID]?.resolver;
  if (!resolver) {
    console.log("No Resolver on Arc in this build.");
    return 1;
  }
  const rpc = getRpcClient(ARC_CHAIN_ID);
  const read = (functionName: "signer" | "operator") =>
    rpc.readContract({ address: resolver, abi: ROLE_ABI, functionName }).catch(() => null);
  const [resolverSigner, operator] = await Promise.all([read("signer"), read("operator")]);

  const client = await getCircleClient("resolution");
  let circleAddress: string | null = null;
  const walletId = env.RESOLUTION_SIGNER_WALLET_ID;
  if (walletId) {
    const w = await client.getWallet({ id: walletId }).catch(() => null);
    circleAddress = w?.data?.wallet.address ?? null;
  }

  console.log("\nCircle settlement signer (D-187)\n");
  console.log(`  Resolver           ${resolver}`);
  console.log(`  Resolver.operator  ${operator ?? "(unreadable)"}`);
  console.log(`  Resolver.signer    ${resolverSigner ?? "(unreadable)"}`);
  console.log(`  Circle wallet      ${circleAddress ?? "(not configured)"}`);
  const signerCreds = circleCredentialsFor("resolution");
  console.log(
    `  Circle credential  ${signerCreds === null ? "(none)" : signerCreds.isolated ? "the signer's own entity" : "SHARED with customer wallets (review F-18, D-192.2)"}`,
  );

  const listed = await client
    .listTransactions({
      blockchain: "ARC",
      operation: "CONTRACT_EXECUTION",
      state: "COMPLETE",
      pageSize: 50,
    })
    .catch(() => null);
  const txs = (listed?.data?.transactions ?? []).map((t) => ({
    createDate: t.createDate,
    firstConfirmDate: t.firstConfirmDate,
  }));
  const lat = confirmLatency(txs);
  console.log(
    lat
      ? `\n  Circle on Arc, create → first confirmation, last ${String(lat.n)} contract calls: ` +
          `median ${lat.medianS.toFixed(1)} s, p90 ${lat.p90S.toFixed(1)} s, max ${lat.maxS.toFixed(1)} s`
      : "\n  No completed Circle contract calls on Arc to time.",
  );

  const r = signerReadiness({
    walletId,
    envAddress: env.RESOLUTION_SIGNER_ADDRESS,
    circleAddress,
    resolverSigner,
  });
  console.log(r.ready ? "\n  ✓ Circle can settle.\n" : "\n  Not ready:");
  for (const p of r.problems) console.log(`  ✗ ${p}`);
  return r.ready ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
