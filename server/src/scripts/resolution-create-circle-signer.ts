/**
 * D-187 — create the Circle settlement wallet:
 * `npm run resolution:create-circle-signer -w @mantua/server`.
 *
 * Creates ONE SCA wallet on Arc in the configured wallet set (the same
 * Gas Station policy sponsors it) and prints its id and address, which go
 * into RESOLUTION_SIGNER_WALLET_ID and RESOLUTION_SIGNER_ADDRESS. Refuses
 * when RESOLUTION_SIGNER_WALLET_ID is already set, so it never makes a
 * second one by accident. The wallet can do nothing on the Resolver until
 * the operator calls setSigner with its address.
 */
import { env } from "../env.ts";
import { createCircleWallet } from "../lib/agent-wallet-create.ts";
import { getAgentWalletSetId } from "../lib/circle/client.ts";

async function main(): Promise<void> {
  if (env.RESOLUTION_SIGNER_WALLET_ID) {
    throw new Error(
      "RESOLUTION_SIGNER_WALLET_ID is already set; refusing to create a second wallet",
    );
  }
  const walletSetId = await getAgentWalletSetId();
  const w = await createCircleWallet(walletSetId, "ARC");
  console.log(`RESOLUTION_SIGNER_WALLET_ID=${w.id}`);
  console.log(`RESOLUTION_SIGNER_ADDRESS=${w.address}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
