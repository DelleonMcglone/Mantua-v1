/**
 * Full market-lifecycle rehearsal on a LOCAL Arc Mainnet fork.
 * `npm run lifecycle:fork-rehearsal -w @mantua/server`
 *
 * Runs the server's own code paths end to end against `arc-anvil` forking
 * Arc Mainnet and the deployed markets stack, and asserts every step:
 *
 *   1. fork up, seeder funded with 100 USDC (native balance, fork only)
 *   2. the capital engine refuses a game the balance cannot cover, sends nothing
 *   3. creation + funding through `createMarketsOnChain` under the engine
 *   4. a second pass for the same game commits and sends nothing
 *   5. a trader buys and sells YES through the periphery (`buildMarketSwap`)
 *   6. keeper FINAL (`runRegistryKeeper`), then settlement through
 *      `planResolution` + `executeResolution` with the D-104 dispute window
 *      and the D-187 settlement submitter, home wins
 *   7. the trader redeems the winning side 1:1; the losing side pays nothing
 *   8. `reclaimSettledMarkets` returns the seeder's liquidity; the engine
 *      records `returnedRaw` and the capital report gives realized P&L
 *   9. a creation that reverts at simulate is marked failed and released
 *
 * SAFETY. Nothing here can reach the real network or a real key:
 * - the process environment is rebuilt from an allowlist before any server
 *   module loads, so no secret from the shell is visible; the database URL
 *   is a stub and the capital store/lease are in memory;
 * - the only RPC upstream is the local fork (public fallbacks off), and the
 *   script aborts if the server's RPC list is anything else;
 * - the only keys are anvil's published dev keys; real role holders are
 *   impersonated on the fork with `anvil_impersonateAccount`;
 * - Circle is never called: the D-187 submitter's Circle transport is
 *   replaced by a send from the impersonated Resolver signer on the fork.
 *
 * One deliberate deviation from production wiring: `reclaimSettledMarkets`
 * takes no writer argument (it always calls `seederWriter`), and the only
 * non-Circle seeder writer is the raw MARKET_SIGNER key, which must derive
 * to `DYNAMIC_MARKET_BY_CHAIN[chain].operator`. So on the fork the registry
 * operator role is handed (two-step, as the real handover did) from the
 * Circle seeder to anvil dev account #2, and that in-memory config field is
 * pointed at it. Creation uses the same raw-key writer, so one seeder
 * identity runs creation, funding and reclaim, exactly as in production.
 *
 * Exit 0 = every step passed; 1 = any failure (SKIPPED steps are reported).
 */
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  type Hex,
  type PublicClient,
  toHex,
} from "viem";

// ─── Environment: an allowlist, set before any server module loads ──────────

const FORK_PORT = 8549;
const FORK_RPC = `http://127.0.0.1:${String(FORK_PORT)}`;
const CHAIN = 5042 as const;

/** anvil's published default accounts — public, worthless outside a fork. */
const ANVIL = {
  trader: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  seeder: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
} as const;

/**
 * `--stack=v3` (review F-8 + F-17): deploy the redeployment candidate on the
 * fork with its own script (contracts/script/DeployMarketStackV3.s.sol) —
 * registry with one-way finality, OperatorRecovery holding the operator
 * seat, the hook, router v3 — and run the whole lifecycle on it, plus a
 * recovery from a lost primary between settlement and reclaim.
 */
const STACK: "deployed" | "v3" = process.argv.includes("--stack=v3") ? "v3" : "deployed";
const RECOVERY_DELAY_SECONDS = 72 * 3600;

const KEEP = ["PATH", "HOME", "TMPDIR", "USER", "SHELL", "LANG", "ARC_ANVIL", "KEEPER_FORK_URL"];
for (const k of Object.keys(process.env))
  if (!KEEP.includes(k)) Reflect.deleteProperty(process.env, k);
Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: "postgres://stub:stub@127.0.0.1:1/stub",
  PRIVY_APP_ID: "rehearsal",
  PRIVY_APP_SECRET: "rehearsal",
  ARC_RPC_URL: FORK_RPC,
  ARC_RPC_PUBLIC_FALLBACK: "0",
  MARKET_SIGNER_PRIVATE_KEY: ANVIL.seeder,
});

const USDC = 1_000_000n;
const WEI_PER_RAW = 1_000_000_000_000n;
const ZERO = "0x0000000000000000000000000000000000000000";
const SEED_RAW = 10n * USDC;
const POLICY = {
  minReserveRaw: 20n * USDC,
  maxActiveMarkets: 8,
  dailyDeployLimitRaw: 80n * USDC,
  maxExposureRaw: 80n * USDC,
};

const ERC20 = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);
const MARKET = parseAbi([
  "function state() view returns (uint8)",
  "function winningOutcome() view returns (uint8)",
  "function redeem()",
  "function split(uint256 amount)",
  "function outstandingSets() view returns (uint256)",
]);
const RESOLVER_SIGNER = parseAbi(["function signer() view returns (address)"]);

// ─── Reporting ──────────────────────────────────────────────────────────────

const results: { step: string; ok: boolean | "skip" }[] = [];
function check(step: string, ok: boolean, detail: string): boolean {
  results.push({ step, ok });
  console.log(`${ok ? "✓" : "✗"} ${step.padEnd(62)} ${detail}`);
  return ok;
}
function skip(step: string, reason: string): void {
  results.push({ step, ok: "skip" });
  console.log(`- ${step.padEnd(62)} SKIPPED: ${reason}`);
}
function note(text: string): void {
  console.log(`  ${text}`);
}
const usd = (raw: bigint) => {
  const neg = raw < 0n;
  const v = neg ? -raw : raw;
  return `${neg ? "-" : ""}${(v / USDC).toString()}.${(v % USDC).toString().padStart(6, "0")}`;
};

async function main() {
  // Dynamic imports: env.ts parses process.env on first load.
  const { logger } = await import("../lib/logger.ts");
  logger.level = "silent";
  const { RPC_UPSTREAMS, getRpcClient } = await import("../lib/rpc-client.ts");
  if (RPC_UPSTREAMS.length !== 1 || RPC_UPSTREAMS[0] !== FORK_RPC) {
    throw new Error(`refusing to run: RPC upstreams are ${RPC_UPSTREAMS.join(", ")}, not the fork`);
  }
  const { arc } = await import("../lib/arc-chain.ts");
  const { startArcFork } = await import("../lib/sports/keeper-fork-harness.ts");
  const { DYNAMIC_MARKET_BY_CHAIN } = await import("../lib/v4-contracts.ts");
  const { MARKETS_BY_CHAIN, MARKETS_PERIPHERY_BY_CHAIN, REGISTRY_ABI, STATE_VIEW_ABI } =
    await import("../lib/markets-contracts.ts");
  const onchain = await import("../lib/sports/markets-onchain.ts");
  const { planMarkets } = await import("../lib/sports/ingest.ts");
  const { planMarketPool } = await import("../lib/sports/market-pool.ts");
  const { buildMarketSwap } = await import("../lib/sports/market-trade-build.ts");
  const { runRegistryKeeper } = await import("../lib/sports/registry-keeper.ts");
  const { EVENT_STATE } = await import("../lib/sports/registry-keeper-plan.ts");
  const { planResolution, executeResolution } = await import("../lib/sports/resolution.ts");
  const { circleResolutionSubmitter } = await import("../lib/sports/circle-resolution-signer.ts");
  const { MarketSendError } = await import("../lib/sports/market-writer.ts");
  const { openCapitalPass } = await import("../lib/seeder-capital/engine.ts");
  const { liveEngineDeps } = await import("../lib/seeder-capital/live.ts");
  const { memoryStore, memoryLease } = await import("../lib/seeder-capital/fakes.test-support.ts");
  const { capitalReportFrom } = await import("../lib/seeder-capital/report.ts");
  const { DEFAULT_PRIORITY } = await import("../lib/seeder-capital/policy.ts");
  const { env } = await import("../env.ts");
  type ProviderEvent = import("../lib/sports/provider.ts").ProviderEvent;
  type ProviderSlate = import("../lib/sports/provider.ts").ProviderSlate;
  type DB = import("../db/client.ts").DB;
  type CapitalAlert = import("../lib/seeder-capital/engine.ts").CapitalAlert;

  const markets = MARKETS_BY_CHAIN[CHAIN];
  const periphery = MARKETS_PERIPHERY_BY_CHAIN[CHAIN];
  const dm = DYNAMIC_MARKET_BY_CHAIN[CHAIN];
  if (!markets || !periphery || !dm) throw new Error("markets stack not configured for Arc");

  const stop = await startArcFork();
  try {
    // ── 1. Fork, roles, balances ──────────────────────────────────────────
    const client = createPublicClient({ chain: arc, transport: http(FORK_RPC) }) as PublicClient;
    if ((await client.getChainId()) !== CHAIN) throw new Error("fork is not chain 5042");
    if ((await getRpcClient(CHAIN).getChainId()) !== CHAIN) throw new Error("server RPC mismatch");
    const rpc = (method: string, params: unknown[]) => client.request({ method, params } as never);
    const forkNow = async () => Number((await client.getBlock()).timestamp);
    const mine = () => rpc("evm_mine", []);
    const warpTo = async (at: number) => {
      await rpc("evm_setNextBlockTimestamp", [at]);
      await mine();
    };
    const setUsdc = (a: `0x${string}`, raw: bigint) =>
      rpc("anvil_setBalance", [a, toHex(raw * WEI_PER_RAW)]);
    const native = (a: `0x${string}`) => client.getBalance({ address: a });
    const erc20 = (token: `0x${string}`, a: `0x${string}`) =>
      client.readContract({ address: token, abi: ERC20, functionName: "balanceOf", args: [a] });
    const usdcOf = (a: `0x${string}`) => erc20(markets.collateral, a);
    const nonce = (a: `0x${string}`) => client.getTransactionCount({ address: a });
    const impersonated = async (a: `0x${string}`) => {
      await rpc("anvil_impersonateAccount", [a]);
      return createWalletClient({ account: a, chain: arc, transport: http(FORK_RPC) });
    };
    const gasOf = async (hashes: readonly Hex[]) => {
      let wei = 0n;
      for (const h of hashes) {
        const r = await client.getTransactionReceipt({ hash: h });
        wei += r.gasUsed * r.effectiveGasPrice;
      }
      return wei;
    };

    const { privateKeyToAccount } = await import("viem/accounts");
    const seeder = privateKeyToAccount(ANVIL.seeder).address;
    const trader = privateKeyToAccount(ANVIL.trader);
    const traderWallet = createWalletClient({
      account: trader,
      chain: arc,
      transport: http(FORK_RPC),
    });

    // Hand the registry operator role (two-step) from today's holder to the
    // rehearsal seeder, on the fork only, and point the in-memory config at
    // it so the server's raw-key seeder writer (and reclaim) routes to it.
    const realOperator = await client.readContract({
      address: dm.registry,
      abi: REGISTRY_ABI,
      functionName: "operator",
    });
    const realKeeper = await client.readContract({
      address: dm.registry,
      abi: REGISTRY_ABI,
      functionName: "keeper",
    });
    const resolverSigner = await client.readContract({
      address: markets.resolver,
      abi: RESOLVER_SIGNER,
      functionName: "signer",
    });
    note(
      `registry operator ${realOperator} · keeper ${realKeeper} · resolver signer ${resolverSigner}`,
    );
    for (const a of [realOperator, realKeeper, resolverSigner]) await setUsdc(a, 5n * USDC);
    let seederRouter: `0x${string}` = ZERO;
    /** Deploy the v3 stack with its forge script and point the in-memory
     *  config at it. The deployer is anvil #4; the recovery key anvil #3. */
    const deployV3 = async () => {
      const { generatePrivateKey, privateKeyToAccount: toAccount } = await import("viem/accounts");
      const { execFileSync } = await import("node:child_process");
      // Fresh keys: anvil's public default accounts carry code on Arc
      // mainnet (delegations), which the deploy script refuses as the
      // recovery key, as it should.
      const keys = {
        deployer: generatePrivateKey(),
        recovery: generatePrivateKey(),
        next: generatePrivateKey(),
      };
      const keyOf = (role: keyof typeof keys) => keys[role];
      const deployer = toAccount(keys.deployer);
      const recoveryKey = toAccount(keys.recovery);
      await setUsdc(deployer.address, 20n * USDC);
      await setUsdc(recoveryKey.address, 5n * USDC);
      const out = execFileSync(
        "forge",
        [
          "script",
          "script/DeployMarketStackV3.s.sol",
          "--root",
          new URL("../../../contracts", import.meta.url).pathname,
          "--rpc-url",
          FORK_RPC,
          "--broadcast",
          "--private-key",
          keyOf("deployer"),
          "--slow",
        ],
        {
          cwd: new URL("../../../contracts", import.meta.url).pathname,
          env: {
            ...process.env,
            POOL_MANAGER: dm.poolManager,
            KEEPER: realKeeper,
            SEEDER: seeder,
            RECOVERY_KEY: recoveryKey.address,
          },
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          maxBuffer: 64 * 1024 * 1024,
        },
      );
      const addr = (label: string) => {
        const m = new RegExp(`${label}\\s+(0x[0-9a-fA-F]{40})`).exec(out);
        if (!m?.[1]) throw new Error(`deploy script printed no ${label}:\n${out.slice(-2000)}`);
        return m[1] as `0x${string}`;
      };
      const deployed = {
        registry: addr("MarketStateRegistry"),
        recovery: addr("OperatorRecovery"),
        hook: addr("DynamicMarketHook"),
        router: addr("SeederLiquidityRouter"),
        recoveryKey,
        keyOf,
      };
      const mutable = dm as { -readonly [K in keyof typeof dm]: (typeof dm)[K] };
      mutable.registry = deployed.registry;
      mutable.hook = deployed.hook;
      mutable.operatorRecovery = deployed.recovery;
      mutable.operator = seeder;
      (periphery as { seederLiquidityRouter: `0x${string}` | null }).seederLiquidityRouter =
        deployed.router;
      seederRouter = deployed.router;
      note(
        `v3 stack (DeployMarketStackV3.s.sol, fresh deployer ${deployer.address}): registry ${deployed.registry} · recovery ${deployed.recovery} · hook ${deployed.hook} · router ${deployed.router}`,
      );
      return deployed;
    };
    const v3 = STACK === "v3" ? await deployV3() : null;
    // The deployed configuration since 2026-12-19: the real OperatorRecovery
    // holds the registry's seat. It stays there; on the fork only, its
    // `primary` (storage slot 0) becomes the rehearsal seeder, so the server
    // runs against the real registry, hook, recovery contract and router v3.
    const deployedRecovery =
      !v3 && dm.operatorRecovery && realOperator.toLowerCase() === dm.operatorRecovery.toLowerCase()
        ? dm.operatorRecovery
        : null;
    // Review F-8 on chain: the registry refuses to leave FINAL.
    const oneWayFinality = Boolean(v3) || Boolean(deployedRecovery);
    if (deployedRecovery) {
      await rpc("anvil_setStorageAt", [
        deployedRecovery,
        "0x0",
        `0x${seeder.slice(2).toLowerCase().padStart(64, "0")}`,
      ]);
      await setUsdc(seeder, 100n * USDC);
      (dm as { operator: `0x${string}` }).operator = seeder;
      const configured = periphery.seederLiquidityRouter;
      if (!configured || !(await client.getCode({ address: configured }))?.length)
        throw new Error("the configured SeederLiquidityRouter has no code on the fork");
      seederRouter = configured;
      note(
        `deployed v3 stack: OperatorRecovery ${deployedRecovery} holds the seat (primary set to the rehearsal seeder on the fork) · router ${seederRouter}`,
      );
    } else if (!v3) {
      const opWallet = await impersonated(realOperator);
      await client.waitForTransactionReceipt({
        hash: await opWallet.writeContract({
          address: dm.registry,
          abi: REGISTRY_ABI,
          functionName: "proposeOperator",
          args: [seeder],
        }),
      });
      await setUsdc(seeder, 100n * USDC);
      const seederWalletLocal = createWalletClient({
        account: privateKeyToAccount(ANVIL.seeder),
        chain: arc,
        transport: http(FORK_RPC),
      });
      await client.waitForTransactionReceipt({
        hash: await seederWalletLocal.writeContract({
          address: dm.registry,
          abi: REGISTRY_ABI,
          functionName: "acceptOperator",
        }),
      });
      (dm as { operator: `0x${string}` }).operator = seeder;

      // R-1: deploy the owned SeederLiquidityRouter on the fork (any account
      // may deploy it; it trusts only the registry operator) and point the
      // in-memory config at it. Production keeps it null until the owner
      // deploys it on Arc.
      // Use the router deployed on Arc when the fork has it (the real
      // contract under test); otherwise deploy the built artifact.
      const configured = periphery.seederLiquidityRouter;
      if (configured && (await client.getCode({ address: configured }))?.length) {
        seederRouter = configured;
        note(`SeederLiquidityRouter: the deployed contract ${seederRouter}`);
      } else {
        const { readFileSync, existsSync } = await import("node:fs");
        const artifact = new URL(
          "../../../contracts/out/SeederLiquidityRouter.sol/SeederLiquidityRouter.json",
          import.meta.url,
        );
        if (!existsSync(artifact)) {
          throw new Error(
            "SeederLiquidityRouter artifact missing: run `forge build --root contracts`",
          );
        }
        const routerJson = JSON.parse(readFileSync(artifact, "utf8")) as {
          abi: readonly unknown[];
          bytecode: { object: Hex };
        };
        const routerDeploy = await traderWallet.deployContract({
          abi: routerJson.abi,
          bytecode: routerJson.bytecode.object,
          args: [dm.poolManager, dm.registry],
        });
        const routerReceipt = await client.waitForTransactionReceipt({ hash: routerDeploy });
        if (!routerReceipt.contractAddress)
          throw new Error("SeederLiquidityRouter deploy failed on the fork");
        seederRouter = routerReceipt.contractAddress;
        (periphery as { seederLiquidityRouter: `0x${string}` | null }).seederLiquidityRouter =
          seederRouter;
        note(`SeederLiquidityRouter deployed on the fork at ${seederRouter}`);
      }
    }
    // Reset to exactly 100 USDC after the acceptOperator gas.
    await setUsdc(seeder, 100n * USDC);
    await mine();
    const writer = onchain.seederWriter(CHAIN);
    const opNow = await client.readContract({
      address: dm.registry,
      abi: REGISTRY_ABI,
      functionName: "operator",
    });
    const { actingOperator } = await import("../lib/sports/halt-watchdog.ts");
    const acting = await actingOperator(client, dm);
    check(
      v3
        ? "1 v3 stack deployed by its script; recovery holds the seat, seeder is primary"
        : deployedRecovery
          ? "1 fork up on the deployed v3 stack; recovery holds the seat, seeder is primary, 100 USDC"
          : "1 fork up, seeder is registry operator, 100 USDC",
      writer !== null &&
        writer.kind === "raw-key" &&
        writer.address === seeder &&
        (v3
          ? opNow === v3.recovery && acting === seeder
          : deployedRecovery
            ? opNow.toLowerCase() === deployedRecovery.toLowerCase() && acting === seeder
            : opNow === seeder) &&
        (await usdcOf(seeder)) === 100n * USDC &&
        (await native(seeder)) === 100n * USDC * WEI_PER_RAW,
      `fork ${FORK_RPC} block ${String(await client.getBlockNumber())} · seeder ${seeder} (anvil #2) · erc20 ${usd(await usdcOf(seeder))} = native/1e12`,
    );
    if (!writer) throw new Error("no seeder writer");

    // The capital engine: live balance + pool reads on the fork, in-memory store and lease.
    const live = liveEngineDeps(CHAIN);
    if (!live) throw new Error("no live engine deps");
    const mem = memoryStore(() => new Date());
    const alerts: CapitalAlert[] = [];
    const deps = {
      ...live,
      store: mem.store,
      lease: memoryLease(),
      alert: (_c: number, a: CapitalAlert) => alerts.push(a),
      now: () => new Date(),
      config: {
        live: true,
        envPaused: false,
        policy: POLICY,
        priority: DEFAULT_PRIORITY,
        gasCooldownMs: 3_600_000,
        staleMs: 15 * 60_000,
        unverifiedBlockMs: 2 * 3_600_000,
        maxBlockAgeSeconds: 120,
        lowBalanceAlertRaw: 25n * USDC,
      },
    };
    const openCapital = async (a: `0x${string}`) => {
      await mine(); // a fresh block, so the engine's block-age check reads "now"
      return openCapitalPass(deps, CHAIN, a);
    };

    // One game, two markets, kickoff two hours ahead of the fork's clock.
    const t0 = await forkNow();
    const kickoff = Math.max(t0, Math.floor(Date.now() / 1000)) + 2 * 3600;
    const team = (abbr: string, name: string) => ({
      providerId: abbr,
      key: `nfl:${abbr}`,
      name,
      abbreviation: abbr,
    });
    const event: ProviderEvent = {
      providerEventId: "fork-rehearsal-game-0001",
      league: "nfl",
      startsAt: kickoff,
      status: "scheduled",
      home: team("HOM", "Home Rehearsals"),
      away: team("AWY", "Away Rehearsals"),
      homeWinProbabilityBps: 6000,
      seasonType: "regular",
    };
    const planned = planMarkets(event, t0, CHAIN);
    const ceiling = onchain.seedSpendCeiling(SEED_RAW);
    note(
      `game ${event.providerEventId}: ${String(planned.length)} markets, seed ${usd(SEED_RAW)} each, engine ceiling ${usd(ceiling)} each`,
    );

    // ── 2. Refusal when the balance cannot cover reserve + seed ───────────
    await setUsdc(seeder, 30n * USDC);
    const nonce2 = await nonce(seeder);
    const refusedRun = await onchain.createMarketsOnChain(planned, CHAIN, SEED_RAW, {
      writer,
      openCapital,
    });
    const refusal = refusedRun?.capital.refused[0]?.refusal ?? "none";
    check(
      "2 engine refuses below reserve + seed, sends nothing",
      refusedRun !== null &&
        refusedRun.created === 0 &&
        ["insufficient_balance", "reserve_floor"].includes(refusal) &&
        (await nonce(seeder)) === nonce2 &&
        (await usdcOf(seeder)) === 30n * USDC &&
        mem.rows.length === 0,
      `balance 30 USDC · refusal ${refusal} (${refusedRun?.capital.refused[0]?.detail ?? "-"}) · txs 0 · commitments 0`,
    );
    await setUsdc(seeder, 100n * USDC);

    // ── 3. Creation + funding ─────────────────────────────────────────────
    const snapshot = (await rpc("evm_snapshot", [])) as string;
    const before3 = await usdcOf(seeder);
    const nonce3 = await nonce(seeder);
    const created = await onchain.createMarketsOnChain(planned, CHAIN, SEED_RAW, {
      writer,
      openCapital,
    });
    const after3 = await usdcOf(seeder);
    const sent3 = (await nonce(seeder)) - nonce3;
    const details = created?.details ?? [];
    const seedRows = mem.rows.filter((r) => r.kind === "seed");
    const target = onchain.seedTargetLiquidityFor(SEED_RAW);
    const onChainOk = await Promise.all(
      details.map(async (d) => {
        const addr = await client.readContract({
          address: markets.factory,
          abi: parseAbi(["function marketOf(bytes32) view returns (address)"]),
          functionName: "marketOf",
          args: [d.marketId],
        });
        const liq = await client.readContract({
          address: periphery.stateView,
          abi: STATE_VIEW_ABI,
          functionName: "getLiquidity",
          args: [d.poolId],
        });
        return addr === d.marketAddress && addr !== ZERO && liq >= target;
      }),
    );
    const spentSum = seedRows.reduce((s, r) => s + (r.spentRaw ?? 0n), 0n);
    const drop = before3 - after3;
    check(
      "3a markets created, pools opened and seeded",
      created !== null &&
        created.created === 2 &&
        created.poolsOpened === 2 &&
        created.poolsSeeded === 2 &&
        created.failures.length === 0 &&
        onChainOk.length === 2 &&
        onChainOk.every(Boolean),
      `created ${String(created?.created)} · opened ${String(created?.poolsOpened)} · seeded ${String(created?.poolsSeeded)} · pool liquidity ≥ ${target.toString()} · failures ${JSON.stringify(created?.failures ?? [])}`,
    );
    check(
      "3b commitments committed + markets marked funded",
      created?.capital.funded === 2 &&
        seedRows.length === 2 &&
        seedRows.every((r) => r.status === "committed") &&
        details.every((d) => mem.funded.has(`${String(CHAIN)}:${d.marketId.toLowerCase()}`)) &&
        // Review F-2: the row the caller writes next must carry the flag.
        created.details.length === 2 &&
        created.details.every((d) => d.funded === true),
      `details funded ${created ? created.details.map((d) => String(d.funded)).join("/") : "none"} · engine funded ${String(created?.capital.funded)} · rows ${seedRows.map((r) => `${r.status}/${usd(r.spentRaw ?? 0n)}`).join(", ")} · txs ${String(sent3)}`,
    );
    check(
      "3c each spend ≤ ceiling, balance drop = Σ measured spend",
      seedRows.every((r) => (r.spentRaw ?? 0n) > 0n && (r.spentRaw ?? 0n) <= ceiling) &&
        spentSum === drop,
      `seeder ${usd(before3)} → ${usd(after3)} (drop ${usd(drop)}) · Σ spentRaw ${usd(spentSum)} · ceiling ${usd(ceiling)}/market`,
    );
    // Review F-7: "funded" is read from the seeder router's own position,
    // never the pool's total, so someone else's liquidity cannot stand in.
    {
      const { seederPositionLiquidity } = await import("../lib/sports/seeder-position.ts");
      const own = await Promise.all(details.map((d) => seederPositionLiquidity(d.poolId, CHAIN)));
      check(
        "3d funded is measured on the seeder's own position (review F-7)",
        own.length === 2 && own.every((l) => l >= target),
        `seeder position liquidity ${own.map(String).join("/")} ≥ target ${target.toString()}`,
      );
    }
    if (spentSum !== drop) {
      note(
        `per-market measured spend: ${seedRows.map((r) => `${r.marketId.slice(0, 10)}… ${usd(r.spentRaw ?? 0n)}`).join("; ")}`,
      );
    }
    const unexplained = alerts.filter((a) => a.id === "seeder_unexplained_balance_change");
    if (unexplained.length > 0)
      note(`engine alerts: ${unexplained.map((a) => a.detail).join(" | ")}`);
    if (details.length !== 2) throw new Error("creation did not produce two markets; stopping");
    const [home, away] =
      details[0].outcomeIndex === 0 ? [details[0], details[1]] : [details[1], details[0]];

    // ── 4. Duplicate creation ─────────────────────────────────────────────
    const rows4 = mem.rows.length;
    const bal4 = await usdcOf(seeder);
    const nonce4 = await nonce(seeder);
    const dup = await onchain.createMarketsOnChain(planned, CHAIN, SEED_RAW, {
      writer,
      openCapital,
    });
    check(
      "4 duplicate pass commits nothing, sends nothing",
      dup !== null &&
        dup.created === 0 &&
        dup.capital.funded === 0 &&
        mem.rows.length === rows4 &&
        (await nonce(seeder)) === nonce4 &&
        (await usdcOf(seeder)) === bal4,
      `created ${String(dup?.created)} · new commitments ${String(mem.rows.length - rows4)} · txs ${String((await nonce(seeder)) - nonce4)} · balance unchanged ${usd(bal4)}`,
    );

    // ── 5. Trading through the periphery ──────────────────────────────────
    await setUsdc(trader.address, 50n * USDC);
    let volumeRaw = 0n;
    // The gas limit the app's wallet uses: the node's estimate plus 25%
    // (client/src/lib/privy/wallet-client.ts). A bare estimate is the least
    // gas that works at the estimate's block time, and the hook does a
    // little more work once a second has passed since the pool's last swap,
    // so a bare estimate made in the same second as a swap runs out of gas
    // when the trade lands one second later (check 5d).
    const withHeadroom = (estimate: bigint) => (estimate * 125n) / 100n;
    const traderSend = async (to: `0x${string}`, data: Hex) => {
      const estimate = await client.estimateGas({ account: trader.address, to, data });
      const hash = await traderWallet.sendTransaction({ to, data, gas: withHeadroom(estimate) });
      const r = await client.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(`trader tx reverted: ${hash}`);
      return hash;
    };
    const { encodeFunctionData } = await import("viem");
    const buyRaw = 1n * USDC;
    let traded = false;
    try {
      const buy = await buildMarketSwap({
        chainId: CHAIN,
        slippageBps: 300,
        marketId: home.marketId,
        marketAddress: home.marketAddress,
        yesToken: home.yesToken,
        direction: "buy",
        amountRaw: buyRaw,
        subject: `game ${event.providerEventId}`,
        nowSeconds: await forkNow(),
      });
      const n0 = await native(trader.address);
      const y0 = await erc20(home.yesToken, trader.address);
      const h1 = await traderSend(
        markets.collateral,
        encodeFunctionData({ abi: ERC20, functionName: "approve", args: [buy.to, buyRaw] }),
      );
      const h2 = await traderSend(buy.to, buy.data);
      const gas = await gasOf([h1, h2]);
      const n1 = await native(trader.address);
      const y1 = await erc20(home.yesToken, trader.address);
      const got = y1 - y0;
      volumeRaw += buyRaw;
      check(
        "5a trader buys YES (home) via buildMarketSwap",
        n0 - n1 === buyRaw * WEI_PER_RAW + gas &&
          got > 0n &&
          got >= BigInt(buy.quote.amountOutMinimum),
        `paid ${usd(buyRaw)} + gas ${usd(gas / WEI_PER_RAW)} · got ${usd(got)} YES (quote ${usd(BigInt(buy.quote.amountOut))}, min ${usd(BigInt(buy.quote.amountOutMinimum))}) · fee ${JSON.stringify(buy.fee)}`,
      );

      const sellRaw = got / 2n;
      const sell = await buildMarketSwap({
        chainId: CHAIN,
        slippageBps: 300,
        marketId: home.marketId,
        marketAddress: home.marketAddress,
        yesToken: home.yesToken,
        direction: "sell",
        amountRaw: sellRaw,
        subject: `game ${event.providerEventId}`,
        nowSeconds: await forkNow(),
      });
      const h3 = await traderSend(
        home.yesToken,
        encodeFunctionData({ abi: ERC20, functionName: "approve", args: [sell.to, sellRaw] }),
      );
      const h4 = await traderSend(sell.to, sell.data);
      const gas2 = await gasOf([h3, h4]);
      const n2 = await native(trader.address);
      const y2 = await erc20(home.yesToken, trader.address);
      const proceedsWei = n2 - n1 + gas2;
      volumeRaw += proceedsWei / WEI_PER_RAW;
      check(
        "5b trader sells half the YES back",
        y1 - y2 === sellRaw &&
          proceedsWei > 0n &&
          proceedsWei / WEI_PER_RAW >= BigInt(sell.quote.amountOutMinimum),
        `sold ${usd(sellRaw)} YES · received ${usd(proceedsWei / WEI_PER_RAW)} USDC (quote ${usd(BigInt(sell.quote.amountOut))}) · gas ${usd(gas2 / WEI_PER_RAW)} · holds ${usd(y2)} YES`,
      );

      // 5d. The cause of the one failed run on 2026-12-19: a sell whose gas
      // was estimated in the same second as the pool's last swap, mined one
      // second later. With the bare estimate it runs out of gas; with the
      // app's headroom it goes through. Block times are set by hand so the
      // result does not depend on the wall clock.
      {
        const at = (await forkNow()) + 5;
        const stake = USDC / 5n;
        const common = {
          chainId: CHAIN,
          slippageBps: 300,
          marketId: home.marketId,
          marketAddress: home.marketAddress,
          yesToken: home.yesToken,
          subject: `game ${event.providerEventId}`,
          nowSeconds: at,
        } as const;
        const held = await erc20(home.yesToken, trader.address);
        const buy2 = await buildMarketSwap({ ...common, direction: "buy", amountRaw: stake });
        await rpc("evm_setNextBlockTimestamp", [at]);
        await traderSend(
          markets.collateral,
          encodeFunctionData({ abi: ERC20, functionName: "approve", args: [buy2.to, stake] }),
        );
        await rpc("evm_setNextBlockTimestamp", [at]);
        await traderSend(buy2.to, buy2.data);
        const bought = (await erc20(home.yesToken, trader.address)) - held;
        const sell2 = await buildMarketSwap({ ...common, direction: "sell", amountRaw: bought });
        await rpc("evm_setNextBlockTimestamp", [at]);
        await traderSend(
          home.yesToken,
          encodeFunctionData({ abi: ERC20, functionName: "approve", args: [sell2.to, bought] }),
        );
        // Estimated at the last swap's own second …
        const bare = await client.estimateGas({
          account: trader.address,
          to: sell2.to,
          data: sell2.data,
        });
        // … mined one second later, first with the bare estimate …
        await rpc("evm_setNextBlockTimestamp", [at + 1]);
        const tight = await client.waitForTransactionReceipt({
          hash: await traderWallet.sendTransaction({ to: sell2.to, data: sell2.data, gas: bare }),
        });
        // … then with the app's headroom.
        const roomy = await client.waitForTransactionReceipt({
          hash: await traderWallet.sendTransaction({
            to: sell2.to,
            data: sell2.data,
            gas: withHeadroom(bare),
          }),
        });
        volumeRaw += stake + BigInt(sell2.quote.amountOut);
        check(
          "5d a sell one second after its gas estimate: bare estimate fails, app headroom succeeds",
          tight.status === "reverted" &&
            roomy.status === "success" &&
            roomy.gasUsed <= withHeadroom(bare) &&
            (await erc20(home.yesToken, trader.address)) === held,
          `estimate ${String(bare)} at the last swap's second · bare: ${tight.status}, used ${String(tight.gasUsed)} · +25%: ${roomy.status}, used ${String(roomy.gasUsed)} of ${String(withHeadroom(bare))}`,
        );
      }

      // The losing-side holding for step 7: 1 USDC split on the away market,
      // NO handed to a third account, so the trader holds only away YES.
      await traderSend(
        markets.collateral,
        encodeFunctionData({
          abi: ERC20,
          functionName: "approve",
          args: [away.marketAddress, USDC],
        }),
      );
      await traderSend(
        away.marketAddress,
        encodeFunctionData({ abi: MARKET, functionName: "split", args: [USDC] }),
      );
      await traderSend(
        away.noToken,
        encodeFunctionData({
          abi: ERC20,
          functionName: "transfer",
          args: ["0x90F79bf6EB2c4f870365E785982E1f101E93b906", USDC],
        }),
      );
      traded = true;
    } catch (err) {
      check("5 trading", false, err instanceof Error ? err.message.slice(0, 300) : String(err));
    }

    // R-1: the seed sits in the seeder's own router, and nobody else can
    // pull it. The old public test router holds nothing of the seeder's.
    {
      const { keccak256, encodePacked } = await import("viem");
      const plan = planMarketPool(home.yesToken, markets.collateral, dm.hook, 0.5);
      const posKey = (owner: `0x${string}`) =>
        keccak256(
          encodePacked(
            ["address", "int24", "int24", "bytes32"],
            [owner, -887_220, 887_220, `0x${"00".repeat(32)}`],
          ),
        );
      const liqOf = (owner: `0x${string}`) =>
        client.readContract({
          address: periphery.stateView,
          abi: STATE_VIEW_ABI,
          functionName: "getPositionLiquidity",
          args: [plan.poolId, posKey(owner)],
        });
      const inRouter = await liqOf(seederRouter);
      const inTestRouter = periphery.poolModifyLiquidityTest
        ? await liqOf(periphery.poolModifyLiquidityTest)
        : 0n;
      let strangerReverted = false;
      let reason = "";
      try {
        await client.simulateContract({
          account: trader.address,
          address: seederRouter,
          abi: (await import("../lib/markets-contracts.ts")).SEEDER_ROUTER_ABI,
          functionName: "modifyLiquidity",
          args: [
            plan.key,
            {
              tickLower: -887_220,
              tickUpper: 887_220,
              liquidityDelta: -inRouter,
              salt: `0x${"00".repeat(32)}`,
            },
            "0x",
            { target: 0n, min: 0n, max: 0n },
          ],
        });
      } catch (err) {
        strangerReverted = true;
        reason =
          err instanceof Error ? (err.message.match(/NotOperator|reverted[^\n]*/)?.[0] ?? "") : "";
      }
      check(
        "5c seed held by the owned router; a stranger cannot withdraw it",
        inRouter > 0n && inTestRouter === 0n && strangerReverted,
        `owned-router liquidity ${inRouter.toString()} · test-router liquidity ${inTestRouter.toString()} · stranger withdrawal ${strangerReverted ? `reverts (${reason})` : "SUCCEEDED"}`,
      );
    }

    // ── 6. Outcome: keeper FINAL, then settlement with the dispute window ─
    const finalAt = kickoff + 3 * 3600;
    const keeperWallet = await impersonated(realKeeper);
    const keeperRows = [home, away].map((d) => ({
      marketId: d.marketId,
      poolId: d.poolId,
      outcomeIndex: d.outcomeIndex,
      marketState: "OPEN",
      openingProbability: d.openingProbability,
      eventStatus: "final",
      startsAt: new Date(kickoff * 1000),
      homeWinProbabilityBps: 10_000,
    }));
    await rpc("evm_setNextBlockTimestamp", [finalAt]);
    const tick = await runRegistryKeeper({} as unknown as DB, CHAIN, finalAt, false, {
      wallet: keeperWallet,
      client,
      candidates: () => Promise.resolve(keeperRows as never),
    });
    const states = await Promise.all(
      [home, away].map((d) =>
        client.readContract({
          address: dm.registry,
          abi: REGISTRY_ABI,
          functionName: "marketState",
          args: [d.poolId],
        }),
      ),
    );
    check(
      "6a keeper (impersonated) writes FINAL to both pools",
      typeof tick === "object" &&
        tick.written === 2 &&
        states.every((s) => s.eventState === EVENT_STATE.FINAL),
      `tick ${typeof tick === "object" ? `written ${String(tick.written)} failures ${JSON.stringify(tick.failures)}` : tick} · eventState ${states.map((s) => s.eventState).join("/")}`,
    );

    let haltGasWei = 0n;
    // ── 6e. Review F-8: a stolen keeper key reopens the pool after FINAL;
    // the operator's halt closes it for good, and the keeper key cannot
    // lift it. Trading then reverts MarketPaused.
    {
      const { runHaltWatchdog } = await import("../lib/sports/halt-watchdog.ts");
      const { toFunctionSelector } = await import("viem");
      // v3 (F-8 on chain): the registry refuses the write outright.
      let reopenWrite = "written";
      if (oneWayFinality) {
        try {
          await client.simulateContract({
            account: keeperWallet.account,
            address: dm.registry,
            abi: [
              ...REGISTRY_ABI,
              ...parseAbi(["error TerminalState(uint8 current, uint8 requested)"]),
            ],
            functionName: "updateMarket",
            args: [home.poolId, 5_000, 10_000, EVENT_STATE.LIVE],
          });
          reopenWrite = "SUCCEEDED";
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          reopenWrite = /TerminalState/.test(msg)
            ? "reverts TerminalState"
            : `reverts (${msg.slice(0, 80)})`;
        }
      } else {
        const reopen = await keeperWallet.writeContract({
          address: dm.registry,
          abi: REGISTRY_ABI,
          functionName: "updateMarket",
          args: [home.poolId, 5_000, 10_000, EVENT_STATE.LIVE],
          chain: keeperWallet.chain,
          account: keeperWallet.account,
        });
        await client.waitForTransactionReceipt({ hash: reopen });
      }
      const reopened = await client.readContract({
        address: dm.registry,
        abi: REGISTRY_ABI,
        functionName: "marketState",
        args: [home.poolId],
      });
      const halt = await runHaltWatchdog({} as unknown as DB, CHAIN, {
        writer,
        client,
        candidates: () => Promise.resolve(keeperRows as never),
      });
      const after = await Promise.all(
        [home, away].map((d) =>
          client.readContract({
            address: dm.registry,
            abi: REGISTRY_ABI,
            functionName: "marketState",
            args: [d.poolId],
          }),
        ),
      );
      if (typeof halt === "object") haltGasWei = await gasOf(halt.txHashes);
      let keeperUnpause = "SUCCEEDED";
      try {
        await client.simulateContract({
          account: keeperWallet.account,
          address: dm.registry,
          abi: REGISTRY_ABI,
          functionName: "setPaused",
          args: [home.poolId, false],
        });
      } catch {
        keeperUnpause = "reverts";
      }
      let swap = "SUCCEEDED";
      try {
        const buy = await buildMarketSwap({
          chainId: CHAIN,
          slippageBps: 300,
          marketId: home.marketId,
          marketAddress: home.marketAddress,
          yesToken: home.yesToken,
          direction: "buy",
          amountRaw: USDC / 10n,
          subject: `game ${event.providerEventId}`,
          nowSeconds: await forkNow(),
        });
        await client.call({ account: trader.address, to: buy.to, data: buy.data });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        swap =
          msg.includes("MarketPaused") || msg.includes(toFunctionSelector("MarketPaused()"))
            ? "reverts MarketPaused"
            : `reverts (${msg.slice(0, 120)})`;
      }
      check(
        oneWayFinality
          ? "6e v3: the keeper key cannot reopen a FINAL pool; the watchdog still pauses it (F-8)"
          : "6e reopened after FINAL by the keeper key → operator halts it; keeper cannot unpause (review F-8)",
        (oneWayFinality
          ? reopenWrite === "reverts TerminalState" && reopened.eventState === EVENT_STATE.FINAL
          : reopened.eventState === EVENT_STATE.LIVE) &&
          typeof halt === "object" &&
          halt.paused === 2 &&
          after.every((st) => st.paused) &&
          keeperUnpause === "reverts" &&
          swap.startsWith("reverts"),
        `keeper LIVE write ${reopenWrite} · state ${String(reopened.eventState)} · halt ${typeof halt === "object" ? `paused ${String(halt.paused)}` : halt} · keeper unpause ${keeperUnpause} · swap ${swap}`,
      );
    }

    const signerWallet = await impersonated(resolverSigner);
    const sentByResolver: string[] = [];
    const submitter = circleResolutionSubmitter({
      address: resolverSigner,
      resolver: markets.resolver,
      readSigner: () =>
        client.readContract({
          address: markets.resolver,
          abi: RESOLVER_SIGNER,
          functionName: "signer",
        }),
      simulate: async (functionName, args) => {
        const { RESOLVER_CONTRACT_ABI } = await import("../lib/markets-contracts.ts");
        await client.simulateContract({
          account: resolverSigner,
          address: markets.resolver,
          abi: RESOLVER_CONTRACT_ABI,
          functionName,
          args: args as never,
        });
      },
      // The Circle transport, replaced: the impersonated signer sends on the fork.
      create: async (to, callData) => {
        const hash = await signerWallet.sendTransaction({ to, data: callData });
        sentByResolver.push(hash);
        return { id: hash };
      },
      awaitReceipt: async (id) => {
        const r = await client.waitForTransactionReceipt({ hash: id as Hex });
        if (r.status !== "success") throw new Error(`settlement tx reverted: ${id}`);
        return { txHash: id };
      },
    });
    const finalEvent = (provider: string): ProviderEvent => ({
      ...event,
      status: "final",
      homeScore: 24,
      awayScore: 17,
      home: { ...event.home, providerId: `${provider}:HOM` },
      away: { ...event.away, providerId: `${provider}:AWY` },
    });
    const windows = new Map<
      string,
      { opensAt: Date; closesAt: Date; outcome: string; heldAt: null; holdNote: null }
    >();
    const gate = {
      windowSeconds: env.RESOLUTION_DISPUTE_WINDOW_SECONDS,
      stateFor: (id: string) => windows.get(id) ?? null,
      open: (id: string, opensAt: Date, closesAt: Date, outcome: string) => {
        windows.set(id, { opensAt, closesAt, outcome, heldAt: null, holdNote: null });
        return Promise.resolve();
      },
    };
    const logRows: { kind: string; outcome: number | null; txHash: string }[] = [];
    const settlePass = async () => {
      const now = await forkNow();
      const slate = (provider: string): ProviderSlate => ({
        provider,
        league: "nfl",
        events: [finalEvent(provider)],
        delayed: false,
        fetchedAt: now * 1000,
      });
      const plan = planResolution(slate("sportradar"), slate("espn"), now, CHAIN);
      return executeResolution(
        plan,
        submitter,
        {
          record: (e) => {
            logRows.push({ kind: e.kind, outcome: e.outcome, txHash: e.txHash });
            return Promise.resolve();
          },
        },
        "fork-rehearsal",
        {
          nowSeconds: now,
          disputeWindow: gate,
          storedEventOf: () => ({
            status: "final",
            homeScore: 24,
            awayScore: 17,
            lastPolledAt: new Date(now * 1000),
          }),
        },
      );
    };
    const pass1 = await settlePass();
    const mState = (a: `0x${string}`) =>
      client.readContract({ address: a, abi: MARKET, functionName: "state" });
    const frozen1 = await Promise.all([mState(home.marketAddress), mState(away.marketAddress)]);
    check(
      "6b first settlement pass: frozen, window opened, nothing resolved",
      pass1.frozen === 2 &&
        pass1.resolved === 0 &&
        pass1.windowsOpened >= 1 &&
        pass1.rejected.length === 0 &&
        frozen1.every((s) => s === 1),
      `frozen ${String(pass1.frozen)} · windows ${String(pass1.windowsOpened)} (${String(gate.windowSeconds)} s) · resolved ${String(pass1.resolved)} · rejected ${String(pass1.rejected.length)} · market states ${frozen1.join("/")} (1 = FROZEN)`,
    );
    const pass1b = await settlePass();
    check(
      "6c inside the window a pass waits",
      pass1b.resolved === 0 && pass1b.awaitingWindow === 2,
      `awaiting ${String(pass1b.awaitingWindow)} · resolved ${String(pass1b.resolved)}`,
    );
    await warpTo(finalAt + gate.windowSeconds + 60);
    const pass2 = await settlePass();
    const st = await Promise.all([mState(home.marketAddress), mState(away.marketAddress)]);
    const wo = await Promise.all(
      [home, away].map((d) =>
        client.readContract({
          address: d.marketAddress,
          abi: MARKET,
          functionName: "winningOutcome",
        }),
      ),
    );
    check(
      "6d after the window: resolved through the Resolver signer, home wins",
      pass2.resolved === 2 &&
        pass2.failures.length === 0 &&
        st.every((s) => s === 2) &&
        wo[0] === 0 &&
        wo[1] === 1 &&
        logRows.filter((r) => r.kind === "resolve").length === 2,
      `resolved ${String(pass2.resolved)} · failures ${JSON.stringify(pass2.failures)} · states ${st.join("/")} (2 = RESOLVED) · home YES won (${String(wo[0])}), away NO won (${String(wo[1])}) · signer txs ${String(sentByResolver.length)}`,
    );

    // ── 7. Redemption ─────────────────────────────────────────────────────
    if (!traded) {
      skip("7 redemption", "step 5 did not leave the trader a position");
    } else {
      const y = await erc20(home.yesToken, trader.address);
      const n0 = await native(trader.address);
      const h = await traderSend(
        home.marketAddress,
        encodeFunctionData({ abi: MARKET, functionName: "redeem" }),
      );
      const gas = await gasOf([h]);
      const n1 = await native(trader.address);
      check(
        "7a trader redeems winning home YES 1:1",
        y > 0n &&
          n1 - n0 + gas === y * WEI_PER_RAW &&
          (await erc20(home.yesToken, trader.address)) === 0n,
        `burned ${usd(y)} YES → received ${usd((n1 - n0 + gas) / WEI_PER_RAW)} USDC`,
      );
      const awayYes = await erc20(away.yesToken, trader.address);
      let losing = "redeem succeeded";
      try {
        await client.simulateContract({
          account: trader.address,
          address: away.marketAddress,
          abi: parseAbi(["function redeem()", "error NothingToRedeem()"]),
          functionName: "redeem",
        });
      } catch (err) {
        losing =
          err instanceof Error && /NothingToRedeem/.test(err.message)
            ? "NothingToRedeem"
            : "other revert";
      }
      check(
        "7b losing side (away YES) redeems nothing",
        awayYes === USDC && losing === "NothingToRedeem",
        `trader holds ${usd(awayYes)} away YES · redeem → ${losing}`,
      );
    }

    // ── R. v3: recovery from a lost primary (review F-17) ────────────────
    // The seeder's key is lost after settlement, with the seed still in the
    // pools. The offline recovery key pauses and locks, starts a primary
    // replacement, waits the full 72 hours, and completes; the new primary
    // then runs the server's reclaim (step 8) and seeds a new game (step R4).
    let actor: `0x${string}` = seeder;
    let active: NonNullable<typeof writer> = writer;
    if (v3) {
      const RECOVERY = parseAbi([
        "function emergencyPause()",
        "function releaseLock()",
        "function initiate(uint8 kind, address target)",
        "function complete()",
        "function cancel()",
        "function primary() view returns (address)",
        "function setGlobalPaused(bool paused)",
        "error NotReady()",
        "error Locked()",
      ]);
      const ROUTER_SEEDER = parseAbi(["function seeder() view returns (address)"]);
      const recoveryWallet = createWalletClient({
        account: v3.recoveryKey,
        chain: arc,
        transport: http(FORK_RPC),
      });
      const newSeeder = privateKeyToAccount(v3.keyOf("next"));
      const sendRec = async (
        functionName: "emergencyPause" | "releaseLock" | "complete",
        args: readonly unknown[] = [],
      ) =>
        client.waitForTransactionReceipt({
          hash: await recoveryWallet.writeContract({
            address: v3.recovery,
            abi: RECOVERY,
            functionName,
            args: args as never,
          }),
        });
      const revertName = async (
        account: `0x${string}`,
        functionName: string,
        args: readonly unknown[] = [],
      ) => {
        try {
          await client.simulateContract({
            account,
            address: v3.recovery,
            abi: RECOVERY,
            functionName: functionName as never,
            args: args,
          });
          return "SUCCEEDED";
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return /NotReady/.test(msg) ? "NotReady" : /Locked/.test(msg) ? "Locked" : "other";
        }
      };
      await sendRec("emergencyPause");
      const initiatedAt = await forkNow();
      await client.waitForTransactionReceipt({
        hash: await recoveryWallet.writeContract({
          address: v3.recovery,
          abi: RECOVERY,
          functionName: "initiate",
          args: [1, newSeeder.address], // Kind.ReplacePrimary
        }),
      });
      // Can the lost key still withdraw the seed?
      const lostKeyWithdraw = async (): Promise<string> => {
        try {
          const plan = planMarketPool(home.yesToken, markets.collateral, dm.hook, 0.5);
          await client.simulateContract({
            account: seeder,
            address: seederRouter,
            abi: (await import("../lib/markets-contracts.ts")).SEEDER_ROUTER_ABI,
            functionName: "modifyLiquidity",
            args: [
              plan.key,
              {
                tickLower: -887_220,
                tickUpper: 887_220,
                liquidityDelta: -1n,
                salt: `0x${"00".repeat(32)}`,
              },
              "0x",
              { target: 0n, min: 0n, max: 0n },
            ],
          });
          return "SUCCEEDED";
        } catch (err) {
          return err instanceof Error && /NotOperator/.test(err.message)
            ? "NotOperator"
            : "reverts";
        }
      };
      const lostCancel = await revertName(seeder, "cancel");
      // Re-check D-1: a stolen primary cannot drain the seed during the lock.
      const lostDrainLocked = await lostKeyWithdraw();
      const lostUnpause = await revertName(seeder, "setGlobalPaused", [false]);
      const paused = await client.readContract({
        address: dm.registry,
        abi: parseAbi(["function globalPaused() view returns (bool)"]),
        functionName: "globalPaused",
      });
      check(
        "R1 recovery key pauses and locks; the lost primary cannot cancel, unpause or drain the seed",
        paused &&
          lostCancel === "Locked" &&
          lostUnpause === "Locked" &&
          lostDrainLocked === "NotOperator",
        `globalPaused ${String(paused)} · lost key cancel → ${lostCancel} · unpause → ${lostUnpause} · withdraw seed → ${lostDrainLocked}`,
      );
      await warpTo(initiatedAt + RECOVERY_DELAY_SECONDS - 2);
      const early = await revertName(v3.recoveryKey.address, "complete");
      await warpTo(initiatedAt + RECOVERY_DELAY_SECONDS + 1);
      await sendRec("complete");
      const primaryNow = await client.readContract({
        address: v3.recovery,
        abi: RECOVERY,
        functionName: "primary",
      });
      const readRouterSeeder = () =>
        client.readContract({ address: seederRouter, abi: ROUTER_SEEDER, functionName: "seeder" });
      // Still locked: nobody controls the seed until the owner releases.
      const seederWhileLocked = await readRouterSeeder();
      await sendRec("releaseLock");
      const routerSeeder = await readRouterSeeder();
      const lostWithdraw = await lostKeyWithdraw();
      check(
        "R2 after the 72-hour delay and the release the new primary controls the seed; the lost key cannot",
        early === "NotReady" &&
          primaryNow === newSeeder.address &&
          seederWhileLocked === "0x0000000000000000000000000000000000000000" &&
          routerSeeder === newSeeder.address &&
          lostWithdraw !== "SUCCEEDED",
        `complete at delay − 2 s → ${early} · primary ${primaryNow} · router.seeder() locked ${seederWhileLocked} → released ${routerSeeder} · lost key withdraw → ${lostWithdraw}`,
      );
      // The owner's runbook: the lock is released, and the new primary resumes.
      await setUsdc(newSeeder.address, 100n * USDC);
      const newWallet = createWalletClient({
        account: newSeeder,
        chain: arc,
        transport: http(FORK_RPC),
      });
      await client.waitForTransactionReceipt({
        hash: await newWallet.writeContract({
          address: v3.recovery,
          abi: RECOVERY,
          functionName: "setGlobalPaused",
          args: [false],
        }),
      });
      // Point the server at the new primary's key (as the owner would set
      // the new signer in Vercel).
      (env as { MARKET_SIGNER_PRIVATE_KEY?: string }).MARKET_SIGNER_PRIVATE_KEY = v3.keyOf("next");
      (dm as { operator: `0x${string}` }).operator = newSeeder.address;
      const next = onchain.seederWriter(CHAIN);
      if (!next || next.address !== newSeeder.address)
        throw new Error("no writer for the new primary");
      active = next;
      actor = newSeeder.address;
    }

    // ── 8. Liquidity reclamation ──────────────────────────────────────────
    const before8 = await usdcOf(actor);
    const nonce8 = await nonce(actor);
    const reclaim = await onchain.reclaimSettledMarkets(
      [home, away].map((d) => ({ marketId: d.marketId, yesToken: d.yesToken, noToken: d.noToken })),
      CHAIN,
      openCapital,
    );
    const after8 = await usdcOf(actor);
    const reclaimedRows = mem.rows.filter((r) => r.kind === "seed");
    const returnedSum = reclaimedRows.reduce((s, r) => s + (r.returnedRaw ?? 0n), 0n);
    const left = await Promise.all([home.yesToken, away.noToken].map((t) => erc20(t, actor)));
    // v3 after recovery: the new primary holds only what the pools paid
    // back (home YES won, so home redeems; away's winning NO is the
    // complement the lost primary kept from the split, and stays there).
    if (v3) {
      const stranded = await erc20(away.noToken, seeder);
      const strandedHome = await erc20(home.noToken, seeder);
      note(
        `recovery residual: the lost primary still holds the split complements — away NO (winner) ${usd(stranded)}, home NO (loser) ${usd(strandedHome)}; recovery moves pool positions, not tokens in the lost wallet`,
      );
    }
    check(
      v3
        ? "8a reclaim by the new primary: both positions withdrawn, its winners redeemed"
        : "8a reclaim withdraws seed LP and redeems the seeder's winners",
      reclaim !== null &&
        reclaim.capital === "open" &&
        reclaim.liquidityWithdrawn === 2 &&
        reclaim.redeemed === (v3 ? 1 : 2) &&
        reclaim.failures.length === 0 &&
        left.every((b) => b === 0n),
      `withdrawn ${String(reclaim?.liquidityWithdrawn)} · redeemed ${String(reclaim?.redeemed)} · failures ${JSON.stringify(reclaim?.failures ?? [])} · txs ${String((await nonce(actor)) - nonce8)}`,
    );
    check(
      "8b commitments reclaimed with measured returnedRaw",
      reclaimedRows.length === 2 &&
        reclaimedRows.every(
          (r) => r.status === "reclaimed" && r.returnedRaw !== null && r.returnedRaw > 0n,
        ) &&
        returnedSum === after8 - before8,
      `seeder ${usd(before8)} → ${usd(after8)} (+${usd(after8 - before8)}) · returnedRaw ${reclaimedRows.map((r) => usd(r.returnedRaw ?? 0n)).join(" + ")}`,
    );
    const report = capitalReportFrom(
      mem.rows.map((r) => ({
        marketId: r.marketId,
        status: r.status,
        spentRaw: r.spentRaw,
        reservedRaw: r.reservedRaw,
        returnedRaw: r.returnedRaw,
        gasCostWei: r.gasCostWei,
      })),
      volumeRaw,
      after8,
    );
    // The seeder's only other flow between step 3 and step 8 is the gas of
    // the operator halt in 6e (review F-8), which is not seed capital; its
    // realized P&L on chain is its balance after reclaim minus before
    // seeding, with that gas added back.
    const haltGasRaw = haltGasWei / WEI_PER_RAW;
    // v3: the seed was spent by the lost primary and returned to the new
    // one, so the chain P&L is (returned to the new primary) − (spent).
    const chainPnl = v3 ? after8 - before8 - drop : after8 - before3 + haltGasRaw;
    // The halt's gas is paid in 18-decimal wei while every balance here is
    // the 6-decimal view (floored), so adding the floored gas back can be
    // one raw unit (0.000001 USDC) off the report. More than that fails.
    const pnlGap = report.realizedPnlRaw - chainPnl;
    check(
      "8c capital report: realized P&L matches the chain",
      (v3 ? pnlGap === 0n : pnlGap >= -1n && pnlGap <= 1n) && report.outstandingRaw === 0n,
      `report: deployed ${usd(report.deployedRaw)} · returned ${usd(returnedSum)} · realized P&L ${usd(report.realizedPnlRaw)} | chain: spent ${usd(drop)} · returned ${usd(after8 - before8)} · P&L ${usd(chainPnl)} · halt gas ${usd(haltGasRaw)} · gas recorded ${usd(report.operatingCostWei / WEI_PER_RAW)} · volume ${usd(report.volumeRaw)}`,
    );

    // ── 9. A creation that reverts at simulate ────────────────────────────
    // The fork's clock is now hours past wall time; a game whose kickoff is
    // ahead of the wall clock (so the server plans it) but behind the chain
    // reverts StartInPast at the writer's simulate — a real revert.
    const failEvent: ProviderEvent = {
      ...event,
      providerEventId: "fork-rehearsal-game-0002-reverts",
      startsAt: Math.floor(Date.now() / 1000) + 3600,
    };
    const forkClock = await forkNow();
    if (failEvent.startsAt >= forkClock) {
      skip(
        "9 failed creation",
        "fork clock is not ahead of the wall clock; cannot force StartInPast",
      );
    } else {
      const failPlanned = planMarkets(failEvent, Math.floor(Date.now() / 1000), CHAIN);
      const sendPhases: string[] = [];
      const watching = {
        address: active.address,
        kind: active.kind,
        async send(call: Parameters<typeof active.send>[0]) {
          try {
            return await active.send(call);
          } catch (err) {
            sendPhases.push(err instanceof MarketSendError ? err.phase : "other");
            throw err;
          }
        },
      };
      const rows9 = mem.rows.length;
      const nonce9 = await nonce(actor);
      const bal9 = await usdcOf(actor);
      const failRun = await onchain.createMarketsOnChain(failPlanned, CHAIN, SEED_RAW, {
        writer: watching,
        openCapital,
      });
      const newRows = mem.rows.slice(rows9);
      const totals = await mem.store.totals(CHAIN, new Date(), 15 * 60_000);
      check(
        "9 simulate revert → commitments failed, capital released",
        failRun !== null &&
          failRun.failures.length === 2 &&
          sendPhases.length === 2 &&
          sendPhases.every((p) => p === "simulate") &&
          newRows.length === 2 &&
          newRows.every((r) => r.status === "failed" && r.spentRaw === 0n) &&
          totals.reservedRaw === 0n &&
          totals.exposureRaw === 0n &&
          (await nonce(actor)) === nonce9 &&
          (await usdcOf(actor)) === bal9,
        `phases ${sendPhases.join(",")} · rows ${newRows.map((r) => r.status).join(",")} · reserved ${usd(totals.reservedRaw)} exposure ${usd(totals.exposureRaw)} · txs ${String((await nonce(actor)) - nonce9)} · error "${(failRun?.failures[0]?.error ?? "").split("\n")[0]?.slice(0, 90) ?? ""}"`,
      );
    }

    const alertIds = [...new Set(alerts.map((a) => a.id))];
    note(`engine alerts raised: ${alertIds.length ? alertIds.join(", ") : "none"}`);

    // ── R4. v3: the new primary seeds a new game through the server ──────
    if (v3) {
      const t4 = await forkNow();
      const event4: ProviderEvent = {
        ...event,
        providerEventId: "fork-rehearsal-game-0003-after-recovery",
        startsAt: t4 + 2 * 3600,
      };
      const planned4 = planMarkets(event4, t4, CHAIN);
      const b4 = await usdcOf(actor);
      const run4 = await onchain.createMarketsOnChain(planned4, CHAIN, SEED_RAW, {
        writer: active,
        openCapital,
      });
      check(
        "R4 the new primary seeds a new game through the server after recovery",
        run4 !== null && run4.created === 2 && run4.poolsSeeded === 2 && run4.failures.length === 0,
        `created ${String(run4?.created)} · seeded ${String(run4?.poolsSeeded)} · failures ${JSON.stringify(run4?.failures ?? [])} · new primary spent ${usd(b4 - (await usdcOf(actor)))}`,
      );
    }

    // ── Diagnostic replay (not a pass/fail step) ──────────────────────────
    if (!v3) {
      // Back to the fork state before step 3, and step 3 again with the
      // engine's block-number read uncached, to separate the two causes of a
      // 3c mismatch: viem's 4 s eth_blockNumber cache on the server client
      // (live.ts `blockNumber`), and per-game reservation reading every
      // ticket's balanceBefore before any market's work.
      const server = getRpcClient(CHAIN);
      note(
        `diagnostic: server client cacheTime ${String(server.cacheTime)} ms; getBlockNumber() ${String(await server.getBlockNumber())} vs uncached ${String(await server.getBlockNumber({ cacheTime: 0 }))}`,
      );
      await rpc("evm_revert", [snapshot]);
      await setUsdc(seeder, 100n * USDC);
      const mem2 = memoryStore(() => new Date());
      const alerts2: CapitalAlert[] = [];
      const deps2 = {
        ...deps,
        store: mem2.store,
        lease: memoryLease(),
        alert: (_c: number, a: CapitalAlert) => alerts2.push(a),
        balances: {
          ...deps.balances,
          blockNumber: () => server.getBlockNumber({ cacheTime: 0 }),
        },
      };
      const b0 = await usdcOf(seeder);
      const replay = await onchain.createMarketsOnChain(planned, CHAIN, SEED_RAW, {
        writer,
        openCapital: async (a) => {
          await mine();
          return openCapitalPass(deps2, CHAIN, a);
        },
      });
      const b1 = await usdcOf(seeder);
      const r2 = mem2.rows.filter((r) => r.kind === "seed");
      note(
        `diagnostic replay of step 3 with uncached block reads: created ${String(replay?.created)} · seeder drop ${usd(b0 - b1)} · per-market spentRaw ${r2.map((r) => usd(r.spentRaw ?? 0n)).join(" + ")} = ${usd(r2.reduce((s, r) => s + (r.spentRaw ?? 0n), 0n))} · statuses ${r2.map((r) => r.status).join(",")}`,
      );
      for (const a of alerts2.filter((x) => x.id === "seeder_unexplained_balance_change")) {
        note(`diagnostic replay alert: ${a.title}: ${a.detail}`);
      }
    }
  } finally {
    stop();
  }

  const failed = results.filter((r) => r.ok === false).length;
  const skipped = results.filter((r) => r.ok === "skip").length;
  console.log(
    failed === 0
      ? `lifecycle fork rehearsal: PASS (${String(results.length - skipped)} checks${skipped ? `, ${String(skipped)} skipped` : ""})`
      : `lifecycle fork rehearsal: FAIL (${String(failed)} of ${String(results.length)} checks)`,
  );
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((err: unknown) => {
  console.error("lifecycle fork rehearsal: error", err instanceof Error ? err.stack : err);
  process.exitCode = 1;
});
