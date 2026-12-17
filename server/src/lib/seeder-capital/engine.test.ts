/**
 * D-189 — the seeder capital engine against in-memory doubles: insufficient
 * balances, concurrent execution, failed transactions, duplicate market
 * creation, Gas Station exhaustion, fail-closed reads and reconciliation.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MarketSendError } from "../sports/market-writer.ts";
import {
  type CapitalPass,
  isGasStationExhausted,
  DEFAULT_POLICY,
  engineConfigFromEnv,
  openCapitalPass,
  type OpenResult,
  verifiedBalance,
} from "./engine.ts";
import { harness, SEEDER, USDC } from "./fakes.test-support.ts";

const M1 = `0x${"a1".repeat(32)}`;
const M2 = `0x${"a2".repeat(32)}`;
const POOL = `0x${"p1".replace("p", "b").repeat(32)}`;

function opened(r: OpenResult): CapitalPass {
  if (r.kind !== "open") throw new Error(`expected an open pass, got ${r.kind}`);
  return r.pass;
}

async function ticket(pass: CapitalPass, marketId = M1, amount = 18n * USDC) {
  const r = await pass.reserve({ marketId, kind: "seed", amountRaw: amount, leagueId: "nfl" });
  if (r.kind !== "ticket") throw new Error(`expected a ticket, got ${JSON.stringify(r)}`);
  return r.ticket;
}

void describe("seeder capital engine (D-189)", () => {
  void describe("fail closed", () => {
    void it("commits nothing until the owner activates it (SEEDER_LIVE)", async () => {
      const h = harness({ config: { live: false } });
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      assert.match(pass.blockedReason() ?? "", /not activated/);
      const r = await pass.reserve({ marketId: M1, kind: "seed", amountRaw: USDC });
      assert.equal(r.kind, "refused");
      assert.equal(h.mem.rows.length, 0);
      await pass.close();
    });

    void it("refuses when the RPC fails, the block is stale, or the two USDC views disagree", async () => {
      for (const breakIt of [
        (c: { failReads: boolean }) => (c.failReads = true),
        (c: { blockAgeSeconds: number }) => (c.blockAgeSeconds = 600),
        (c: { disagree: boolean }) => (c.disagree = true),
      ]) {
        const h = harness();
        breakIt(h.chain);
        const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
        assert.equal(pass.blockedReason(), "balance unverified");
        const r = await pass.reserve({ marketId: M1, kind: "seed", amountRaw: USDC });
        assert.ok(r.kind === "refused" && r.refusal === "balance_unverified");
        assert.ok(h.alerts.some((a) => a.id === "seeder_balance_unverified"));
        await pass.close();
      }
    });

    void it("verifiedBalance accepts the native view cut to 6 decimals", async () => {
      const h = harness({ balance: 1_234_567n });
      const r = await verifiedBalance(h.deps.balances, SEEDER, Math.floor(Date.now() / 1000), 1e12);
      assert.deepEqual(r, { ok: true, raw: 1_234_567n, block: 100n });
    });

    void it("the database pause and the env pause both stop commitments", async () => {
      const h = harness();
      await h.mem.store.setControl(5042, { paused: true, reason: "incident", setBy: "test" });
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      assert.match(pass.blockedReason() ?? "", /paused: incident/);
      await pass.close();
      const h2 = harness({ config: { envPaused: true } });
      const pass2 = opened(await openCapitalPass(h2.deps, 5042, SEEDER));
      assert.match(pass2.blockedReason() ?? "", /SEEDER_CAPITAL_PAUSED/);
      await pass2.close();
    });
  });

  void describe("insufficient balances and limits", () => {
    void it("refuses a commitment larger than the free balance", async () => {
      const h = harness({ balance: 10n * USDC });
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const r = await pass.reserve({ marketId: M1, kind: "seed", amountRaw: 18n * USDC });
      assert.ok(r.kind === "refused" && r.refusal === "insufficient_balance");
      assert.equal(h.mem.rows.length, 0, "nothing is reserved");
      await pass.close();
    });

    void it("keeps the minimum reserve untouched", async () => {
      const h = harness({
        balance: 25n * USDC,
        config: {
          policy: {
            minReserveRaw: 10n * USDC,
            maxActiveMarkets: 10,
            dailyDeployLimitRaw: 1000n * USDC,
            maxExposureRaw: 1000n * USDC,
          },
        },
      });
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const r = await pass.reserve({ marketId: M1, kind: "seed", amountRaw: 18n * USDC });
      assert.ok(r.kind === "refused" && r.refusal === "reserve_floor");
      await pass.close();
    });

    void it("stops at the active-market, daily and exposure limits", async () => {
      const cases = [
        { policy: { maxActiveMarkets: 1 }, refusal: "max_active_markets" },
        { policy: { dailyDeployLimitRaw: 20n * USDC }, refusal: "daily_limit" },
        { policy: { maxExposureRaw: 20n * USDC }, refusal: "exposure_limit" },
      ];
      for (const c of cases) {
        const h = harness({
          config: {
            policy: {
              minReserveRaw: 0n,
              maxActiveMarkets: 50,
              dailyDeployLimitRaw: 1000n * USDC,
              maxExposureRaw: 1000n * USDC,
              ...c.policy,
            },
          },
        });
        const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
        await ticket(pass, M1);
        const r = await pass.reserve({ marketId: M2, kind: "seed", amountRaw: 18n * USDC });
        assert.ok(
          r.kind === "refused" && r.refusal === c.refusal,
          `${c.refusal}: ${JSON.stringify(r)}`,
        );
        await pass.close();
      }
    });

    void it("counts in-flight reservations as spent (a second job cannot reuse them)", async () => {
      const h = harness({
        balance: 30n * USDC,
        config: {
          policy: {
            minReserveRaw: 0n,
            maxActiveMarkets: 50,
            dailyDeployLimitRaw: 1000n * USDC,
            maxExposureRaw: 1000n * USDC,
          },
        },
      });
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      await ticket(pass, M1, 18n * USDC);
      await pass.close(); // crash-like: reserved, never settled
      const pass2 = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const r = await pass2.reserve({ marketId: M2, kind: "seed", amountRaw: 18n * USDC });
      assert.ok(r.kind === "refused" && r.refusal === "insufficient_balance");
      await pass2.close();
    });
  });

  void describe("concurrent execution and duplicates", () => {
    void it("a second job cannot open a pass while the first holds the lease", async () => {
      const h = harness();
      const first = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const second = await openCapitalPass(h.deps, 5042, SEEDER);
      assert.equal(second.kind, "busy");
      await first.close();
      await opened(await openCapitalPass(h.deps, 5042, SEEDER)).close();
    });

    void it("a lease that cannot be read refuses to run", async () => {
      const h = harness();
      h.deps.lease = {
        acquire: () => Promise.reject(new Error("db down")),
        release: () => Promise.resolve(),
      };
      const r = await openCapitalPass(h.deps, 5042, SEEDER);
      assert.equal(r.kind, "error");
    });

    void it("the same market is never funded twice (duplicate creation)", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      await ticket(pass, M1);
      const again = await pass.reserve({ marketId: M1, kind: "seed", amountRaw: 18n * USDC });
      assert.equal(again.kind, "refused", "an in-flight market is refused");
      await pass.close();
      // Even a store-level race is caught: the unique rule refuses it.
      const id = await h.mem.store.reserve({
        chainId: 5042,
        marketId: M1,
        kind: "seed",
        runId: "x",
        leagueId: null,
        poolId: null,
        reservedRaw: USDC,
      });
      assert.equal(id, null);
    });

    void it("an already-funded market is skipped, not re-funded", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass, M1);
      h.chain.balance -= 17n * USDC;
      assert.equal(
        await pass.settle(t, { txHashes: ["0x1"], poolFunded: true, poolId: POOL }),
        "funded",
      );
      assert.equal(await pass.marketStatus(M1), "funded");
      const r = await pass.reserve({ marketId: M1, kind: "seed", amountRaw: 18n * USDC });
      assert.equal(r.kind, "skip");
      await pass.close();
    });
  });

  void describe("transaction outcomes", () => {
    void it("funded: spent measured from the balance, market marked funded", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass);
      h.chain.balance -= 16n * USDC;
      const out = await pass.settle(t, {
        txHashes: ["0xa", "0xb"],
        poolFunded: true,
        poolId: POOL,
      });
      assert.equal(out, "funded");
      const row = h.mem.rows.at(0);
      assert.ok(row);
      assert.equal(row.status, "committed");
      assert.equal(row.spentRaw, 16n * USDC);
      assert.ok(h.mem.funded.has(`5042:${M1}`));
      await pass.close();
    });

    void it("R-3: a game's markets are each charged only their own spend", async () => {
      // Both markets of a game are reserved first, then worked in turn: the
      // second must be measured from the balance after the first, not from
      // when it was reserved (which charged it for both markets).
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t1 = await ticket(pass, M1);
      const t2 = await ticket(pass, M2);
      const b1 = await pass.begin(t1);
      assert.ok(b1);
      h.chain.balance -= 12n * USDC;
      assert.equal(await pass.settle(b1, { txHashes: ["0xa"], poolFunded: true }), "funded");
      const b2 = await pass.begin(t2);
      assert.ok(b2);
      h.chain.balance -= 12n * USDC;
      assert.equal(await pass.settle(b2, { txHashes: ["0xb"], poolFunded: true }), "funded");
      const spent = h.mem.rows.map((r) => r.spentRaw);
      assert.deepEqual(spent, [12n * USDC, 12n * USDC]);
      assert.ok(!h.alerts.some((a) => a.severity === "critical"), JSON.stringify(h.alerts));
      await pass.close();
    });

    void it("R-3: begin refuses when the balance cannot be verified", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass);
      h.chain.failReads = true;
      assert.equal(await pass.begin(t), null);
      await pass.close();
    });

    void it("a revert before anything was sent releases the capital", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass);
      const out = await pass.settle(t, {
        txHashes: [],
        error: new MarketSendError("simulate", new Error("execution reverted")),
      });
      assert.equal(out, "failed");
      assert.equal(h.mem.rows[0]?.status, "failed");
      assert.equal(h.mem.funded.size, 0);
      await pass.close();
    });

    void it("a failure after some capital left is partial: counted, not funded, alerted", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass);
      h.chain.balance -= 8n * USDC; // split went through, LP leg did not
      const out = await pass.settle(t, {
        txHashes: ["0xsplit"],
        poolFunded: false,
        poolId: POOL,
        error: new MarketSendError("simulate", new Error("LP reverted")),
      });
      assert.equal(out, "partial");
      assert.equal(h.mem.rows[0]?.spentRaw, 8n * USDC);
      assert.equal(h.mem.funded.size, 0, "a partly funded market is not tradable");
      assert.ok(h.alerts.some((a) => a.id === "seeder_partial_funding"));
      assert.equal(await pass.marketStatus(M1), "partial");
      await pass.close();
    });

    void it("an unknown outcome (receipt timeout) stays unverified and counted", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass);
      const out = await pass.settle(t, {
        txHashes: [],
        error: new MarketSendError("receipt", new Error("timed out"), "circle:abc"),
      });
      assert.equal(out, "unverified");
      assert.equal(h.mem.rows[0]?.status, "unverified");
      assert.deepEqual(h.mem.rows[0]?.txHashes, ["circle:abc"]);
      assert.ok(h.alerts.some((a) => a.id === "seeder_commitment_unverified"));
      await pass.close();
    });

    void it("a balance that cannot be read after the work is unverified, not success", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass);
      h.chain.failReads = true;
      assert.equal(await pass.settle(t, { txHashes: ["0x1"], poolFunded: true }), "unverified");
      await pass.close();
    });
  });

  void describe("Gas Station exhaustion", () => {
    void it("recognises Circle's refusals", () => {
      assert.ok(isGasStationExhausted(new Error("Gas Station policy limit exceeded")));
      assert.ok(
        isGasStationExhausted(
          new MarketSendError(
            "receipt",
            Object.assign(new Error("FAILED"), { errorReason: "INSUFFICIENT_NATIVE_TOKEN" }),
          ),
        ),
      );
      assert.ok(!isGasStationExhausted(new Error("execution reverted: NotOperator")));
    });

    void it("stops the pass, sets a cooldown, and the next pass stays blocked", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass, M1);
      const out = await pass.settle(t, {
        txHashes: [],
        error: new MarketSendError("submit", new Error("gas station daily spending limit reached")),
      });
      assert.equal(out, "failed", "nothing was spent");
      assert.ok(h.alerts.some((a) => a.id === "seeder_gas_station_exhausted"));
      const r = await pass.reserve({ marketId: M2, kind: "seed", amountRaw: 18n * USDC });
      assert.ok(r.kind === "refused" && r.refusal === "gas_station_cooldown");
      await pass.close();
      const next = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      assert.match(next.blockedReason() ?? "", /Gas Station cooldown/);
      await next.close();
      h.advance(61 * 60_000);
      const later = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      assert.equal(later.blockedReason(), null);
      await later.close();
    });
  });

  void describe("reconciliation", () => {
    void it("a crashed pass's reservation becomes unverified, then committed once its pool shows funded", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass);
      await h.mem.store.update(t.id, { poolId: POOL });
      await pass.close();
      h.advance(20 * 60_000);
      const p2 = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      assert.equal(h.mem.rows[0]?.status, "unverified");
      await p2.close();
      h.chain.fundedPools.add(POOL);
      const p3 = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      assert.equal(h.mem.rows[0]?.status, "committed");
      assert.ok(h.mem.funded.has(`5042:${M1}`));
      await p3.close();
    });

    void it("an unverified commitment older than two hours blocks new funding until resolved", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass);
      await pass.settle(t, {
        txHashes: [],
        error: new MarketSendError("receipt", new Error("timeout")),
      });
      await pass.close();
      h.advance(3 * 3_600_000);
      const p2 = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      assert.match(p2.blockedReason() ?? "", /unverified for over 2h/);
      await p2.close();
      await h.mem.store.update(t.id, { status: "failed", spentRaw: 0n });
      const p3 = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      assert.equal(p3.blockedReason(), null);
      await p3.close();
    });

    void it("reclaim records the USDC returned against the market's commitments", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass);
      h.chain.balance -= 16n * USDC;
      await pass.settle(t, { txHashes: ["0x1"], poolFunded: true, poolId: POOL });
      await pass.reclaimed(M1, 17n * USDC);
      assert.equal(h.mem.rows[0]?.status, "reclaimed");
      assert.equal(h.mem.rows[0]?.returnedRaw, 17n * USDC);
      await pass.close();
    });
  });

  void describe("review F-9 and F-12", () => {
    void it("a pass that lost its lease commits nothing more", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      // The lease expired and another pass took it.
      h.lease.holders.set("seeder-capital:5042", "another-run");
      const r = await pass.reserve({ marketId: M1, kind: "seed", amountRaw: USDC });
      assert.ok(r.kind === "refused" && r.refusal === "lease_lost");
      assert.equal(h.mem.rows.length, 0);
      await pass.close();
    });

    void it("a crashed reservation with no pool id heals from the chain", async () => {
      const h = harness();
      const POOL2: `0x${string}` = `0x${"c2".repeat(32)}`;
      h.deps.poolIdOf = (m) => Promise.resolve(m.toLowerCase() === M1 ? POOL2 : "absent");
      const p1 = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      await ticket(p1, M1);
      await ticket(p1, M2);
      await p1.close(); // crash: both reserved, neither knows its pool
      h.chain.fundedPools.add(POOL2);
      h.advance(16 * 60_000);
      const p2 = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const byMarket = (m: string) => h.mem.rows.find((r) => r.marketId === m.toLowerCase());
      // M1's market exists and its pool is funded: committed.
      assert.equal(byMarket(M1)?.status, "committed");
      assert.equal(byMarket(M1)?.poolId, POOL2);
      // M2's market was never created: nothing was seeded, capital released.
      assert.equal(byMarket(M2)?.status, "failed");
      assert.equal(p2.blockedReason(), null);
      await p2.close();
    });

    void it("a reclaim that failed part way stays open and adds up", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const t = await ticket(pass);
      h.chain.balance -= 16n * USDC;
      await pass.settle(t, { txHashes: ["0x1"], poolFunded: true, poolId: POOL });
      await pass.reclaimIncomplete(M1, 10n * USDC, "redeem reverted");
      assert.equal(h.mem.rows[0]?.status, "committed");
      assert.equal(h.mem.rows[0]?.returnedRaw, 10n * USDC);
      assert.ok(h.alerts.some((a) => a.id === "seeder_reclaim_incomplete"));
      await pass.reclaimed(M1, 7n * USDC);
      assert.equal(h.mem.rows[0]?.status, "reclaimed");
      assert.equal(h.mem.rows[0]?.returnedRaw, 17n * USDC);
      await pass.close();
    });
  });

  void describe("review F-10 — separate allocations", () => {
    void it("real combo liquidity is refused by default; a game market is not", async () => {
      const h = harness();
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      const combo = await pass.reserve({
        marketId: M1,
        kind: "seed",
        amountRaw: USDC,
        scope: "combo",
      });
      if (combo.kind !== "refused") throw new Error("expected a refusal");
      assert.equal(combo.refusal, "allocation_limit");
      assert.match(combo.detail, /combo allocation/);
      const game = await pass.reserve({ marketId: M2, kind: "seed", amountRaw: USDC });
      assert.equal(game.kind, "ticket");
      await pass.close();
    });

    void it("each allocation counts only its own commitments", async () => {
      const h = harness({
        config: {
          policy: {
            ...h0Policy(),
            allocations: {
              standard: {
                maxActiveMarkets: 1,
                dailyDeployLimitRaw: 100n * USDC,
                maxExposureRaw: 100n * USDC,
              },
              combo: {
                maxActiveMarkets: 1,
                dailyDeployLimitRaw: 100n * USDC,
                maxExposureRaw: 100n * USDC,
              },
            },
          },
        },
      });
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      assert.equal(
        (await pass.reserve({ marketId: M1, kind: "seed", amountRaw: USDC })).kind,
        "ticket",
      );
      // The standard allocation is full; the combo one is not.
      const M3 = `0x${"a3".repeat(32)}`;
      const second = await pass.reserve({ marketId: M3, kind: "seed", amountRaw: USDC });
      assert.ok(second.kind === "refused" && second.refusal === "allocation_limit");
      const combo = await pass.reserve({
        marketId: M2,
        kind: "seed",
        amountRaw: USDC,
        scope: "combo",
      });
      assert.equal(combo.kind, "ticket");
      assert.equal(h.mem.rows.find((r) => r.marketId === M2.toLowerCase())?.scope, "combo");
      await pass.close();
    });

    void it("an allocation larger than the global limit is still held to the global limit", async () => {
      const h = harness({
        config: {
          policy: {
            ...h0Policy(),
            maxExposureRaw: 20n * USDC,
            allocations: {
              standard: {
                maxActiveMarkets: 10,
                dailyDeployLimitRaw: 100n * USDC,
                maxExposureRaw: 100n * USDC,
              },
              combo: {
                maxActiveMarkets: 10,
                dailyDeployLimitRaw: 1000n * USDC,
                maxExposureRaw: 1000n * USDC,
              },
            },
          },
        },
      });
      const pass = opened(await openCapitalPass(h.deps, 5042, SEEDER));
      assert.equal(
        (await pass.reserve({ marketId: M1, kind: "seed", amountRaw: 15n * USDC })).kind,
        "ticket",
      );
      const over = await pass.reserve({
        marketId: M2,
        kind: "seed",
        amountRaw: 10n * USDC,
        scope: "combo",
      });
      assert.ok(over.kind === "refused" && over.refusal === "exposure_limit");
      await pass.close();
    });

    void it("the env defaults: standard = the global limits, combo = zero", () => {
      const cfg = engineConfigFromEnv({
        SEEDER_MAX_EXPOSURE_USDC: "80",
        SEEDER_MAX_ACTIVE_MARKETS: "8",
      });
      assert.deepEqual(cfg.policy.allocations?.combo, {
        maxActiveMarkets: 0,
        dailyDeployLimitRaw: 0n,
        maxExposureRaw: 0n,
      });
      const standard = cfg.policy.allocations.standard;
      assert.ok(standard);
      assert.equal(standard.maxExposureRaw, 80n * USDC);
      assert.equal(standard.maxActiveMarkets, 8);
      const on = engineConfigFromEnv({
        SEEDER_COMBO_MAX_ACTIVE_MARKETS: "2",
        SEEDER_COMBO_MAX_EXPOSURE_USDC: "40",
        SEEDER_COMBO_DAILY_DEPLOY_USDC: "40",
      });
      assert.equal(on.policy.allocations?.combo?.maxExposureRaw, 40n * USDC);
    });
  });
});

function h0Policy() {
  return { ...DEFAULT_POLICY };
}
