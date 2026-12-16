/**
 * Key separation — create the Circle seeder wallet:
 * `npm run markets:create-circle-seeder -w @mantua/server`.
 * One SCA wallet on Arc in the configured wallet set; prints the values
 * for SEEDER_WALLET_ID and SEEDER_ADDRESS. Refuses when SEEDER_WALLET_ID
 * is already set, so it never makes a second one by accident.
 */
import { env } from "../env.ts";
import { createCircleWallet } from "../lib/agent-wallet-create.ts";
import { getAgentWalletSetId } from "../lib/circle/client.ts";

async function main(): Promise<void> {
  if (env.SEEDER_WALLET_ID) {
    throw new Error("SEEDER_WALLET_ID is already set; refusing to create a second wallet");
  }
  const w = await createCircleWallet(await getAgentWalletSetId(), "ARC");
  console.log(`SEEDER_WALLET_ID=${w.id}`);
  console.log(`SEEDER_ADDRESS=${w.address}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
