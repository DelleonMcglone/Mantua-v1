/**
 * Review F-11 — the owner signs a settlement override proposal, offline.
 *
 *   npm run override:sign -w @mantua/server -- <proposal.json> [--account <name>]
 *
 * `<proposal.json>` is the JSON the propose route returned. The script
 * shows what is being approved, then runs Foundry's `cast wallet sign`
 * with the owner's keystore (default account `mantua-override-owner`);
 * cast asks the owner for the keystore password. The private key never
 * touches the server or this process's environment. It prints the
 * signature to pass to POST /api/ops/resolution/override as
 * `ownerSignature`, after checking it recovers the expected address.
 *
 * Creating the keystore is the owner's one-time step (see
 * docs/ops/readiness/settlement-override.md); nothing here creates keys.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { keccak256, recoverMessageAddress, toBytes } from "viem";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--") && a !== arg("--account"));
  if (!file) throw new Error("usage: override:sign <proposal.json> [--account <name>]");
  const proposal = JSON.parse(readFileSync(file, "utf8")) as {
    message?: unknown;
    evidence?: unknown;
    note?: unknown;
    providerEventId?: unknown;
  };
  if (
    typeof proposal.message !== "string" ||
    !proposal.message.startsWith("mantua-settlement-override/1\n")
  ) {
    throw new Error("not an override proposal (no mantua-settlement-override/1 message)");
  }
  // Review N5: show the evidence itself, and check it is what the hash binds.
  const evidence = typeof proposal.evidence === "string" ? proposal.evidence : null;
  const line = proposal.message.split("\n").find((l) => l.startsWith("evidence: "));
  if (!evidence || line !== `evidence: ${keccak256(toBytes(evidence))}`) {
    throw new Error(
      "the proposal's evidence text does not match the hash in the message; do not sign",
    );
  }
  process.stderr.write(
    `\nGame (provider event): ${typeof proposal.providerEventId === "string" ? proposal.providerEventId : "unknown"}\nNote: ${typeof proposal.note === "string" ? proposal.note : ""}\nEvidence:\n${evidence}\n\nCheck the market id on the explorer before signing.\n`,
  );
  const account = arg("--account") ?? "mantua-override-owner";
  process.stderr.write(
    `\nYou are approving:\n\n${proposal.message}\n\nCheck every line before typing the password.\n\n`,
  );
  const out = spawnSync("cast", ["wallet", "sign", "--account", account, proposal.message], {
    stdio: ["inherit", "pipe", "inherit"],
    encoding: "utf8",
  });
  if (out.status !== 0) throw new Error("cast wallet sign failed");
  const signature = out.stdout.trim() as `0x${string}`;
  const signer = await recoverMessageAddress({ message: proposal.message, signature });
  process.stderr.write(`signed by ${signer}\n`);
  process.stdout.write(`${signature}\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
