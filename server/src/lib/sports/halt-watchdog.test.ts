/** Review F-8 — the operator halt for finished games (halt-watchdog.ts). */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { DB } from "../../db/client.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import type { ContractCall, MarketWriter } from "./market-writer.ts";
import { planHalts, runHaltWatchdog, type HaltInput } from "./halt-watchdog.ts";
import type { KeeperCandidateRow } from "./store.ts";

const pool = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as `0x${string}`;
const market = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as `0x${string}`;

function input(n: number, eventStatus: string, paused = false, registered = true): HaltInput {
  return { marketId: market(n), poolId: pool(n), eventStatus, onChain: { registered, paused } };
}

void describe("review F-8 — planHalts", () => {
  void it("pauses a registered, unpaused pool whose game is final or cancelled", () => {
    const plan = planHalts([
      input(1, "final"),
      input(2, "cancelled"),
      input(3, "in_progress"),
      input(4, "scheduled"),
      input(5, "postponed"),
      input(6, "final", true),
      input(7, "final", false, false),
    ]);
    assert.deepEqual(
      plan.map((p) => p.marketId),
      [market(1), market(2)],
    );
  });
});

function candidate(n: number, eventStatus: string): KeeperCandidateRow {
  return {
    marketId: market(n),
    poolId: pool(n),
    outcomeIndex: 0,
    marketState: "FROZEN",
    openingProbability: 0.5,
    eventStatus,
    startsAt: new Date(0),
    homeWinProbabilityBps: null,
  } as KeeperCandidateRow;
}

void describe("review F-8 — runHaltWatchdog", () => {
  // The registry as a stolen keeper key left it: game final, state LIVE again.
  const reopened = {
    readContract: () =>
      Promise.resolve({ registered: true, paused: false, eventState: 1 } as never),
  };

  void it("the operator pauses a pool a keeper write reopened after the final", async () => {
    const sent: ContractCall[] = [];
    const writer: MarketWriter = {
      address: market(99),
      kind: "circle",
      send: (call) => {
        sent.push(call);
        return Promise.resolve(pool(1000));
      },
    };
    const r = await runHaltWatchdog({} as DB, ARC_CHAIN_ID, {
      writer,
      client: reopened as never,
      candidates: () => Promise.resolve([candidate(1, "final"), candidate(2, "in_progress")]),
    });
    assert.notEqual(typeof r, "string");
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.functionName, "setPaused");
    assert.deepEqual(sent[0]?.args, [pool(1), true]);
  });

  void it("without the operator signer it signs nothing and reports disabled", async () => {
    const r = await runHaltWatchdog({} as DB, ARC_CHAIN_ID, {
      writer: null,
      client: reopened as never,
      candidates: () => Promise.resolve([candidate(1, "final")]),
    });
    assert.equal(r, "disabled (no operator signer)");
  });

  void it("an already-paused pool is left alone", async () => {
    const sent: ContractCall[] = [];
    const r = await runHaltWatchdog({} as DB, ARC_CHAIN_ID, {
      writer: {
        address: market(99),
        kind: "circle",
        send: (c) => (sent.push(c), Promise.resolve(pool(1))),
      },
      client: { readContract: () => Promise.resolve({ registered: true, paused: true } as never) },
      candidates: () => Promise.resolve([candidate(1, "final")]),
    });
    assert.notEqual(typeof r, "string");
    assert.equal(sent.length, 0);
  });
});
