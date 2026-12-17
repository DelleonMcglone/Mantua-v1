/**
 * Seeder capital engine (D-189) — the owner's controls:
 *
 *   npm run seeder:capital -w @mantua/server -- status
 *   npm run seeder:capital -w @mantua/server -- report [days]
 *   npm run seeder:capital -w @mantua/server -- pause "<reason>"
 *   npm run seeder:capital -w @mantua/server -- resume
 *   npm run seeder:capital -w @mantua/server -- resolve <commitment-id> failed|committed "<note>"
 *
 * `pause` takes effect on the next pass, no deploy needed. `resolve` is how
 * the owner settles a commitment the engine could not verify (after
 * checking its transactions on the explorer): `failed` releases its
 * capital, `committed` keeps it counted as out. Status and report only read.
 */
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { seederCapitalCommitments } from "../db/schema/seeder-capital.ts";
import { env } from "../env.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import { engineConfigFromEnv, verifiedBalance } from "../lib/seeder-capital/engine.ts";
import { liveEngineDeps } from "../lib/seeder-capital/live.ts";
import { fmt } from "../lib/seeder-capital/policy.ts";
import { readCapitalReport } from "../lib/seeder-capital/report.ts";
import { drizzleCapitalStore } from "../lib/seeder-capital/store.ts";

const chainId = ARC_CHAIN_ID;
const store = drizzleCapitalStore(db);

async function balance(): Promise<bigint | null> {
  const deps = liveEngineDeps(chainId);
  const seeder = env.SEEDER_ADDRESS as `0x${string}` | undefined;
  if (!deps || !seeder) return null;
  const r = await verifiedBalance(deps.balances, seeder, Math.floor(Date.now() / 1000), 120);
  return r.ok ? r.raw : null;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const [cmd, a1, a2, a3] = [argv.at(0), argv.at(1), argv.at(2), argv.at(3)];
  const cfg = engineConfigFromEnv(env as unknown as Record<string, string | undefined>);
  switch (cmd) {
    case "status": {
      const [control, totals, bal, live] = await Promise.all([
        store.control(chainId),
        store.totals(chainId, new Date(), cfg.staleMs),
        balance(),
        store.live(chainId),
      ]);
      console.log(`\nSeeder capital (chain ${String(chainId)})\n`);
      console.log(`  activated (SEEDER_LIVE)  ${cfg.live ? "yes" : "NO — nothing is committed"}`);
      console.log(
        `  paused                   ${control?.paused ? `yes: ${control.reason ?? ""}` : cfg.envPaused ? "yes (env)" : "no"}`,
      );
      console.log(
        `  Gas Station cooldown     ${control?.gasStationCooldownUntil?.toISOString() ?? "none"}`,
      );
      console.log(`  balance (verified)       ${bal === null ? "unverified" : fmt(bal)}`);
      console.log(
        `  in flight / exposure     ${fmt(totals.reservedRaw)} / ${fmt(totals.exposureRaw)}`,
      );
      console.log(
        `  active markets           ${String(totals.activeMarkets)} of ${String(cfg.policy.maxActiveMarkets)}`,
      );
      console.log(
        `  deployed today           ${fmt(totals.deployedTodayRaw)} of ${fmt(cfg.policy.dailyDeployLimitRaw)}`,
      );
      console.log(
        `  reserve / max exposure   ${fmt(cfg.policy.minReserveRaw)} / ${fmt(cfg.policy.maxExposureRaw)}`,
      );
      const unverified = live.filter((c) => c.status === "unverified");
      for (const c of unverified) {
        console.log(
          `  ! unverified ${c.id} ${c.kind} ${c.marketId} txs ${c.txHashes.join(", ") || "none"}`,
        );
      }
      console.log("");
      return;
    }
    case "report": {
      const days = Number(a1 ?? "30");
      const since = new Date(Date.now() - days * 86_400_000);
      const r = await readCapitalReport(db, chainId, since, await balance());
      console.log(`\nSeeder capital, last ${String(days)} days\n`);
      console.log(`  markets                 ${String(r.markets)}`);
      console.log(`  deployed                ${fmt(r.deployedRaw)}`);
      console.log(`  outstanding             ${fmt(r.outstandingRaw)}`);
      console.log(
        `  utilization             ${r.utilization === null ? "n/a" : `${(r.utilization * 100).toFixed(1)}%`}`,
      );
      console.log(`  market volume           ${fmt(r.volumeRaw)}`);
      console.log(
        `  liquidity efficiency    ${r.liquidityEfficiency === null ? "n/a" : `${r.liquidityEfficiency.toFixed(2)}× volume per USDC deployed`}`,
      );
      console.log(
        `  operating cost (gas)    ${(Number(r.operatingCostWei) / 1e18).toFixed(6)} USDC`,
      );
      console.log(
        `  realized P&L            ${fmt(r.realizedPnlRaw)}${r.unmeasuredReclaims ? ` (${String(r.unmeasuredReclaims)} reclaim(s) unmeasured)` : ""}`,
      );
      console.log("");
      return;
    }
    case "pause": {
      if (!a1) throw new Error('pause needs a reason: pause "<reason>"');
      await store.setControl(chainId, {
        paused: true,
        reason: a1.slice(0, 500),
        setBy: "owner-cli",
      });
      console.log("Paused. The next pass commits nothing.");
      return;
    }
    case "resume": {
      await store.setControl(chainId, {
        paused: false,
        reason: null,
        gasStationCooldownUntil: null,
        setBy: "owner-cli",
      });
      console.log(`Resumed${cfg.live ? "" : " (still inactive: SEEDER_LIVE is not 1)"}.`);
      return;
    }
    case "resolve": {
      if (!a1 || (a2 !== "failed" && a2 !== "committed") || !a3) {
        throw new Error('resolve <commitment-id> failed|committed "<note>"');
      }
      const rows = await db
        .select({ status: seederCapitalCommitments.status })
        .from(seederCapitalCommitments)
        .where(
          and(eq(seederCapitalCommitments.id, a1), eq(seederCapitalCommitments.chainId, chainId)),
        );
      if (rows.at(0)?.status !== "unverified" && rows.at(0)?.status !== "reserved") {
        throw new Error(
          `commitment ${a1} is ${rows.at(0)?.status ?? "not found"}; only unverified ones are resolved`,
        );
      }
      await store.update(a1, {
        status: a2,
        ...(a2 === "failed" ? { spentRaw: 0n } : {}),
        error: `owner resolved: ${a3.slice(0, 400)}`,
      });
      console.log(`Commitment ${a1} → ${a2}.`);
      return;
    }
    default:
      throw new Error(
        'usage: status | report [days] | pause "<reason>" | resume | resolve <id> failed|committed "<note>"',
      );
  }
}

main().then(
  () => process.exit(0),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
