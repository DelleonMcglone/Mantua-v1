/**
 * SEC-010b residual — the scheduled combo monitor's hedge buy reserves the
 * daily cap before the swap is sent, carries the reservation to the
 * finalizer, and hands it back only when nothing was submitted.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { reservedHedgeBuy } = await import("./combo-monitor-run.ts");
const { buildFinalizationPlan } = await import("../circle/finalize.ts");

/** The finalizer's plan for the hedge payload this module writes. */
function comboTradePlanForTests(outcome: "confirmed" | "failed") {
  const plan = buildFinalizationPlan({
    kind: "combo_trade",
    status: "pending",
    state: outcome === "confirmed" ? "COMPLETE" : "FAILED",
    circleTxId: "ctx-1",
    txHash: "0xh",
    errorReason: null,
    payload: {
      comboId: "c-1",
      userId: "u-1",
      marketId: "",
      direction: "buy",
      amountRaw: "25000000",
      expectedOutRaw: "0",
      agentAddress: WALLET.address,
      hedge: true,
      provisionalSpendingUsd: 25,
      provisionalSpendDate: "2026-12-23",
    },
    source: "webhook",
  });
  assert.ok(plan, "the finalizer accepts the hedge payload");
  return plan.effects;
}

type HedgeLeg = NonNullable<Parameters<typeof reservedHedgeBuy>[1]>;
type HedgeCall = Parameters<HedgeLeg>[0];

const WALLET = { circleWalletId: "w-1", address: "0x00000000000000000000000000000000000000a1" };
const ARGS = {
  wallet: WALLET,
  userId: "u-1",
  comboId: "c-1",
  providerEventId: "401",
  hedgeOutcomeIndex: 1 as const,
  amountRaw: 25_000_000n,
  chainId: 5042 as const,
};

function fakeIo() {
  const log: string[] = [];
  return {
    log,
    io: {
      reserve: (addr: string, usd: number) => {
        log.push(`reserve ${addr} ${String(usd)}`);
        return Promise.resolve("2026-12-23");
      },
      reverse: (addr: string, usd: number) => {
        log.push(`reverse ${addr} ${String(usd)}`);
        return Promise.resolve();
      },
    },
  };
}

void describe("SEC-010b residual — scheduled hedge buys reserve the cap", () => {
  void it("reserves before the swap and tells the finalizer what it reserved", async () => {
    const { log, io } = fakeIo();
    let seen: HedgeCall | null = null;
    const hedge = ((call: HedgeCall) => {
      log.push("swap");
      seen = call;
      call.spend?.submitted();
      return Promise.resolve({ txHash: "0xh", marketId: "0xm", finalizedBy: "poll" });
    }) as unknown as HedgeLeg;
    await reservedHedgeBuy(ARGS, hedge, io);
    assert.deepEqual(log, [`reserve ${WALLET.address} 25`, "swap"]);
    const payload = (seen as unknown as HedgeCall).ledger?.payload as Record<string, unknown>;
    assert.equal(payload["provisionalSpendingUsd"], 25);
    assert.equal(payload["hedge"], true);
    assert.equal(payload["direction"], "buy");
  });

  void it("a cap refusal stops the hedge before anything is sent", async () => {
    const log: string[] = [];
    const io = {
      reserve: () => Promise.reject(new Error("Daily spending cap exceeded")),
      reverse: () => {
        log.push("reverse");
        return Promise.resolve();
      },
    };
    const hedge = (() => {
      log.push("swap");
      return Promise.resolve({});
    }) as unknown as HedgeLeg;
    await assert.rejects(reservedHedgeBuy(ARGS, hedge, io), /cap exceeded/);
    assert.deepEqual(log, []);
  });

  void it("a failure before submission hands the reservation back", async () => {
    const { log, io } = fakeIo();
    const hedge = (() => Promise.reject(new Error("quote failed"))) as unknown as HedgeLeg;
    await assert.rejects(reservedHedgeBuy(ARGS, hedge, io), /quote failed/);
    assert.deepEqual(log, [`reserve ${WALLET.address} 25`, `reverse ${WALLET.address} 25`]);
  });

  void it("a failure after submission leaves the reservation to the finalizer", async () => {
    const { log, io } = fakeIo();
    const hedge = ((call: HedgeCall) => {
      call.spend?.submitted();
      return Promise.reject(new Error("receipt reverted"));
    }) as unknown as HedgeLeg;
    await assert.rejects(reservedHedgeBuy(ARGS, hedge, io), /reverted/);
    assert.deepEqual(log, [`reserve ${WALLET.address} 25`]);
  });

  void it("the finalizer keeps the reservation on confirm and reverses it on a revert", () => {
    const confirmed = comboTradePlanForTests("confirmed");
    assert.equal(
      confirmed.some((e) => e.type === "record_spend"),
      false,
      "no second spend on top of the reservation",
    );
    const failed = comboTradePlanForTests("failed");
    const back = failed.flatMap((e) => (e.type === "reverse_spend" ? [e.usdValue] : []));
    assert.deepEqual(back, [25]);
  });
});
