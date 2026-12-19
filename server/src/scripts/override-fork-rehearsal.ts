/**
 * Review F-11 / D-192.4 — the owner override rehearsal, on a fork.
 *
 *   npm run override:fork-rehearsal -w @mantua/server -- --owner 0x<address> [--account <name>]
 *   npm run override:fork-rehearsal -w @mantua/server -- --self-test
 *
 * One override is proposed, signed and executed end to end:
 *
 * - on a local `arc-anvil` fork of Arc Mainnet, against the deployed
 *   MarketFactory and Resolver, on a market that exists only on the fork;
 * - through the real routes (`createResolutionOpsRouter`) over HTTP, with
 *   the real ops-key guard, the real approval checks and the real D-187
 *   settlement submitter;
 * - signed by the owner's offline keystore: this script runs Foundry's
 *   `cast wallet sign`, and `cast` asks the owner for the password. The key
 *   and the password never enter this process.
 *
 * What is replaced, and only this:
 *
 * - Circle is never called: the submitter's transport is a send from the
 *   Resolver's signer, impersonated on the fork;
 * - the stores are in memory, and audit rows are captured in memory;
 * - the clock is moved past the review delay instead of waiting it out;
 * - every environment variable is removed from this process except a short
 *   allowlist, and the ops key is a random value made for this run.
 *
 * Nothing is sent to Arc Mainnet, and the signature it produces settles
 * nothing anywhere else: the authorization it approves (id and nonce)
 * exists only in this process, and the market only on the fork.
 *
 * `--self-test` signs with a throwaway key made in this process. It proves
 * the harness only, never the owner's keystore.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import {
  createPublicClient,
  createWalletClient,
  http,
  isAddress,
  keccak256,
  recoverMessageAddress,
  toBytes,
  toHex,
  type Hex,
  type PublicClient,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const FORK_PORT = 8549;
const FORK_RPC = `http://127.0.0.1:${String(FORK_PORT)}`;
const CHAIN = 5042 as const;
/** anvil's published default account #1 — public, worthless outside a fork. */
const ANVIL_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const DELAY_MS = 30 * 60_000;
const TTL_MS = 24 * 3_600_000;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const SELF_TEST = process.argv.includes("--self-test");
const OWNER_ARG = arg("--owner");
const ACCOUNT = arg("--account") ?? "mantua-override-owner";

const KEEP = ["PATH", "HOME", "TMPDIR", "USER", "SHELL", "LANG", "ARC_ANVIL", "KEEPER_FORK_URL"];
for (const k of Object.keys(process.env))
  if (!KEEP.includes(k)) Reflect.deleteProperty(process.env, k);
const OPS_KEY = randomBytes(32).toString("hex");
Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: "postgres://stub:stub@127.0.0.1:1/stub",
  PRIVY_APP_ID: "rehearsal",
  PRIVY_APP_SECRET: "rehearsal",
  ARC_RPC_URL: FORK_RPC,
  ARC_RPC_PUBLIC_FALLBACK: "0",
  CRON_SECRET: randomBytes(32).toString("hex"),
  RESOLUTION_OPS_KEY: OPS_KEY,
});

let failures = 0;
let checks = 0;
function check(step: string, ok: boolean, detail: string): boolean {
  checks += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? "✓" : "✗"} ${step.padEnd(64)} ${detail}`);
  return ok;
}

interface AuditRow {
  action: string;
  outcome: string;
  reason: string | null;
  txHash?: string | null;
}

async function main(): Promise<void> {
  if (!SELF_TEST && (!OWNER_ARG || !isAddress(OWNER_ARG))) {
    throw new Error(
      "usage: override:fork-rehearsal --owner 0x<the keystore's public address> [--account <name>]\n       override:fork-rehearsal --self-test",
    );
  }
  const { logger } = await import("../lib/logger.ts");
  logger.level = "silent";
  const { RPC_UPSTREAMS } = await import("../lib/rpc-client.ts");
  if (RPC_UPSTREAMS.length !== 1 || RPC_UPSTREAMS[0] !== FORK_RPC) {
    throw new Error(`refusing to run: RPC upstreams are ${RPC_UPSTREAMS.join(", ")}, not the fork`);
  }
  const { arc } = await import("../lib/arc-chain.ts");
  const { startArcFork } = await import("../lib/sports/keeper-fork-harness.ts");
  const { MARKETS_BY_CHAIN, MARKET_ABI, MARKET_FACTORY_ABI, RESOLVER_CONTRACT_ABI } =
    await import("../lib/markets-contracts.ts");
  const { circleResolutionSubmitter } = await import("../lib/sports/circle-resolution-signer.ts");
  const { memoryOverrideAuthStore } = await import("../lib/sports/override-authorization.ts");
  const { createResolutionOpsRouter } = await import("../routes/resolution-ops.ts");
  const { db } = await import("../db/client.ts");
  const { parseAbi } = await import("viem");
  const express = (await import("express")).default;
  type Deps = NonNullable<Parameters<typeof createResolutionOpsRouter>[0]>;

  const markets = MARKETS_BY_CHAIN[CHAIN];
  if (!markets) throw new Error("markets stack not configured for Arc");

  // Audit rows go to memory, never to a database.
  const audits: AuditRow[] = [];
  (db as unknown as { insert: unknown }).insert = () => ({
    values: (row: AuditRow) => {
      audits.push(row);
      return Promise.resolve();
    },
  });

  const selfTestKey = SELF_TEST ? privateKeyToAccount(generatePrivateKey()) : null;
  const owner = (selfTestKey?.address ?? OWNER_ARG) as `0x${string}`;
  const stranger = privateKeyToAccount(generatePrivateKey());

  const stop = await startArcFork();
  let server: Server | null = null;
  try {
    const client = createPublicClient({ chain: arc, transport: http(FORK_RPC) }) as PublicClient;
    if ((await client.getChainId()) !== CHAIN) throw new Error("fork is not chain 5042");
    const rpc = (method: string, params: unknown[]) => client.request({ method, params } as never);
    const block = await client.getBlock();

    // ── 1. A market that exists only on the fork ──────────────────────────
    const resolverSigner = await client.readContract({
      address: markets.resolver,
      abi: parseAbi(["function signer() view returns (address)"]),
      functionName: "signer",
    });
    const creator = createWalletClient({
      account: privateKeyToAccount(ANVIL_KEY),
      chain: arc,
      transport: http(FORK_RPC),
    });
    await rpc("anvil_setBalance", [creator.account.address, toHex(10n ** 20n)]);
    await rpc("anvil_setBalance", [resolverSigner, toHex(10n ** 20n)]);
    const marketId = keccak256(toBytes(`override-rehearsal:${randomBytes(8).toString("hex")}`));
    const startsAt = Number(block.timestamp) + 30;
    const createHash = await creator.writeContract({
      address: markets.factory,
      abi: MARKET_FACTORY_ABI,
      functionName: "createMarketIfAbsent",
      args: [marketId, BigInt(startsAt), "FORK REHEARSAL — not a real market"],
    });
    await client.waitForTransactionReceipt({ hash: createHash });
    await rpc("evm_setNextBlockTimestamp", [startsAt + 3600]);
    await rpc("evm_mine", []);
    const market = await client.readContract({
      address: markets.factory,
      abi: MARKET_FACTORY_ABI,
      functionName: "marketOf",
      args: [marketId],
    });
    const STATES = ["OPEN", "FROZEN", "RESOLVED", "SETTLED", "INVALID"] as const;
    const chainState = async () =>
      STATES[
        await client.readContract({ address: market, abi: MARKET_ABI, functionName: "state" })
      ] ?? "UNKNOWN";
    check(
      "1 fork up; a market that exists only on the fork",
      (await chainState()) === "OPEN",
      `fork block ${String(block.number)} · market ${marketId} at ${market} · state ${await chainState()} · Resolver signer ${resolverSigner}`,
    );

    // ── The real submitter, with Circle's transport replaced ──────────────
    await rpc("anvil_impersonateAccount", [resolverSigner]);
    const signerWallet = createWalletClient({
      account: resolverSigner,
      chain: arc,
      transport: http(FORK_RPC),
    });
    const sent: Hex[] = [];
    const submitter = circleResolutionSubmitter({
      address: resolverSigner,
      resolver: markets.resolver,
      readSigner: () => Promise.resolve(resolverSigner),
      simulate: async (functionName, args) => {
        await client.simulateContract({
          account: resolverSigner,
          address: markets.resolver,
          abi: RESOLVER_CONTRACT_ABI,
          functionName,
          args: args as never,
        });
      },
      create: async (to, callData) => {
        const hash = await signerWallet.sendTransaction({ to, data: callData });
        sent.push(hash);
        return { id: hash };
      },
      awaitReceipt: async (id) => {
        const r = await client.waitForTransactionReceipt({ hash: id as Hex });
        if (r.status !== "success") throw new Error(`settlement tx reverted: ${id}`);
        return { txHash: id };
      },
    });

    // ── The real routes on an ephemeral port ──────────────────────────────
    const clock = { t: Date.now() };
    const cfg: { ownerAddress: string | null } = { ownerAddress: null };
    const records: unknown[] = [];
    const authStore = memoryOverrideAuthStore();
    const deps: Deps = {
      now: () => new Date(clock.t),
      authStore,
      overrideAuth: () => ({
        ownerAddress: cfg.ownerAddress,
        serverSigners: [resolverSigner, creator.account.address],
        reviewDelayMs: DELAY_MS,
        ttlMs: TTL_MS,
      }),
      leaseStore: () => ({
        acquire: () => Promise.resolve(true),
        release: () => Promise.resolve(),
      }),
      submitterFor: () => submitter,
      logFor: () => ({
        record: (r: unknown) => {
          records.push(r);
          return Promise.resolve();
        },
      }),
      store: {
        marketContext: async (id: string) =>
          id.toLowerCase() === marketId.toLowerCase()
            ? { state: await chainState(), providerEventId: "fork-rehearsal-game" }
            : null,
        markManuallyResolved: () => Promise.resolve(),
      },
    } as unknown as Deps;
    const app = express();
    app.use(express.json());
    app.use(createResolutionOpsRouter(deps));
    const origin = await new Promise<string>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server?.address();
        if (!addr || typeof addr === "string") throw new Error("no ephemeral port");
        resolve(`http://127.0.0.1:${String(addr.port)}`);
      });
    });
    const post = async (path: string, body: unknown, key: string | null = OPS_KEY) => {
      const res = await fetch(`${origin}/api/ops/resolution${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(key ? { authorization: `Bearer ${key}` } : {}),
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const text = (k: string): string => {
        const v = json[k];
        return typeof v === "string" ? v : "";
      };
      return { status: res.status, code: text("code"), text };
    };
    const proposeBody = {
      marketId,
      action: "resolve",
      outcome: 0,
      note: "FORK REHEARSAL — not a real market",
      evidence: "Rehearsal of the owner override path (review F-11, D-192.4). No real game.",
    };

    // ── 2. Closed without an owner address, and without the ops key ───────
    const closed = await post("/override/propose", proposeBody);
    cfg.ownerAddress = resolverSigner;
    const serverKey = await post("/override/propose", proposeBody);
    cfg.ownerAddress = owner;
    const noKey = await post("/override/propose", proposeBody, null);
    const wrongKey = await post("/override/propose", proposeBody, "0".repeat(64));
    check(
      "2 closed with no owner address, a server key as owner, or no ops key",
      closed.status === 503 &&
        closed.code === "OWNER_AUTH_NOT_CONFIGURED" &&
        serverKey.status === 503 &&
        noKey.status === 401 &&
        wrongKey.status === 401,
      `no owner address → ${String(closed.status)} ${closed.code} · owner = Resolver signer → ${String(serverKey.status)} ${serverKey.code} · no ops key → ${String(noKey.status)} · wrong ops key → ${String(wrongKey.status)}`,
    );

    // ── 3. Propose ────────────────────────────────────────────────────────
    const proposed = await post("/override/propose", proposeBody);
    const authorizationId = proposed.text("authorizationId");
    const message = proposed.text("message");
    check(
      "3 proposed with the ops key: a message to sign, nothing sent",
      proposed.status === 200 &&
        message.startsWith("mantua-settlement-override/1\n") &&
        message.includes(marketId.toLowerCase()) &&
        sent.length === 0,
      `authorization ${authorizationId} · not before ${proposed.text("notBefore")} · txs ${String(sent.length)}`,
    );

    if (proposed.status !== 200) {
      throw new Error(
        `the proposal was refused (${String(proposed.status)} ${proposed.code}); nothing to sign. If --owner is one of the server's own addresses, use the offline keystore's address.`,
      );
    }

    // ── 4. The owner signs ────────────────────────────────────────────────
    let signature: Hex;
    if (selfTestKey) {
      signature = await selfTestKey.signMessage({ message });
    } else {
      process.stderr.write(
        `\nYou are approving this FORK REHEARSAL message (nothing real is settled):\n\n${message}\n\ncast will now ask for the password of the keystore "${ACCOUNT}".\n\n`,
      );
      const out = spawnSync("cast", ["wallet", "sign", "--account", ACCOUNT, message], {
        stdio: ["inherit", "pipe", "inherit"],
        encoding: "utf8",
      });
      if (out.status !== 0)
        throw new Error("cast wallet sign failed (wrong password, or no such keystore)");
      signature = out.stdout.trim() as Hex;
    }
    const recovered = await recoverMessageAddress({ message, signature });
    const signedByOwner = recovered.toLowerCase() === owner.toLowerCase();
    check(
      SELF_TEST
        ? "4 signed (SELF-TEST: a throwaway key, not the owner's keystore)"
        : `4 signed by the owner's keystore "${ACCOUNT}"`,
      signedByOwner,
      `signature recovers ${recovered} · expected ${owner}`,
    );
    if (!signedByOwner) {
      throw new Error(
        "the keystore's address is not the --owner address. Check which address you wrote down when the keystore was created.",
      );
    }
    const execBody = {
      marketId,
      action: "resolve",
      outcome: 0,
      authorizationId,
      ownerSignature: signature,
    };

    // ── 5. Refusals, each sending nothing ─────────────────────────────────
    const early = await post("/override", execBody);
    clock.t += DELAY_MS + 1000;
    const strangerSig = await stranger.signMessage({ message });
    const forged = await post("/override", { ...execBody, ownerSignature: strangerSig });
    const otherOutcome = await post("/override", { ...execBody, outcome: 1 });
    const asVoid = await post("/override", { ...execBody, action: "void", outcome: undefined });
    const signatureOnly = await post("/override", execBody, null);
    check(
      "5 refused: early, forged, changed outcome or action, no ops key",
      early.status === 425 &&
        early.code === "REVIEW_DELAY" &&
        forged.status === 403 &&
        forged.code === "OWNER_SIGNATURE_INVALID" &&
        otherOutcome.code === "AUTHORIZATION_MISMATCH" &&
        asVoid.code === "AUTHORIZATION_MISMATCH" &&
        signatureOnly.status === 401 &&
        sent.length === 0 &&
        (await chainState()) === "OPEN",
      `before the delay → ${String(early.status)} ${early.code} · a stranger's signature → ${String(forged.status)} ${forged.code} · outcome changed → ${otherOutcome.code} · action changed → ${asVoid.code} · the signature without the ops key → ${String(signatureOnly.status)} · txs ${String(sent.length)} · state ${await chainState()}`,
    );

    // ── 6. A cancelled proposal cannot be executed ────────────────────────
    const second = await post("/override/propose", proposeBody);
    const secondId = second.text("authorizationId");
    const cancel = await post("/override/cancel", { authorizationId: secondId, note: "rehearsal" });
    clock.t += DELAY_MS + 1000;
    const cancelled = await post("/override", { ...execBody, authorizationId: secondId });
    check(
      "6 a cancelled proposal cannot be executed",
      cancel.status === 200 && cancelled.code === "AUTHORIZATION_CANCELLED" && sent.length === 0,
      `cancel → ${String(cancel.status)} · execute → ${String(cancelled.status)} ${cancelled.code} · txs ${String(sent.length)}`,
    );

    // ── 7. Execute ────────────────────────────────────────────────────────
    const executed = await post("/override", execBody);
    const txHash = executed.text("txHash");
    const stateAfter = await chainState();
    check(
      "7 executed: the market is RESOLVED on the fork, by the Resolver signer",
      executed.status === 200 && stateAfter === "RESOLVED" && sent.includes(txHash as Hex),
      `${String(executed.status)} · tx ${txHash} · state ${stateAfter} · txs ${String(sent.length)} (freeze, resolve)`,
    );

    // ── 8. One use ────────────────────────────────────────────────────────
    const before = sent.length;
    const replay = await post("/override", execBody);
    const used = (await authStore.get(authorizationId))?.usedAt ?? null;
    check(
      "8 the authorization is used up: a replay sends nothing",
      replay.status === 409 && sent.length === before && used !== null,
      `replay → ${String(replay.status)} ${replay.code} · authorization usedAt ${used ? used.toISOString() : "null"} · new txs ${String(sent.length - before)}`,
    );

    // ── 9. The record ─────────────────────────────────────────────────────
    const record = records[0] as
      | {
          method?: string;
          evidence?: { approvedBy?: { ownerAddress?: string; authorizationId?: string } };
        }
      | undefined;
    const ok = audits.filter((a) => a.outcome === "success").length;
    const refused = audits.filter((a) => a.outcome === "failure").length;
    check(
      "9 the settlement record names the owner and the authorization",
      records.length === 1 &&
        record?.method === "manual" &&
        record.evidence?.approvedBy?.ownerAddress?.toLowerCase() === owner.toLowerCase() &&
        record.evidence.approvedBy.authorizationId === authorizationId &&
        refused >= 4,
      `resolution rows ${String(records.length)} (method ${String(record?.method)}) · approvedBy ${String(record?.evidence?.approvedBy?.ownerAddress)} · audit rows: ${String(ok)} success, ${String(refused)} refusals`,
    );
  } finally {
    (server as Server | null)?.close();
    stop();
  }
  const mode = SELF_TEST
    ? "SELF-TEST (throwaway key; proves the harness only)"
    : `owner keystore "${ACCOUNT}"`;
  console.log(
    `override fork rehearsal, ${mode}: ${failures === 0 ? "PASS" : "FAIL"} (${String(checks)} checks)`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
