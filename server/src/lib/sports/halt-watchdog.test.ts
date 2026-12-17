/** Review F-8 — the operator halt for finished games (halt-watchdog.ts). */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { toHex } from "viem";
import type { DB } from "../../db/client.ts";
import type { Alert } from "../alerts.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import type { ContractCall, MarketWriter } from "./market-writer.ts";
import { planHalts, runHaltWatchdog, type HaltCandidate, type HaltInput } from "./halt-watchdog.ts";

/** The watchdog reads candidates through the injected port; no DB is used. */
const NO_DB = null as unknown as DB;

const pool = (n: number) => toHex(n, { size: 32 });
const market = (n: number) => toHex(n, { size: 20 });
const OPERATOR = market(99);

function input(n: number, eventStatus: string, paused = false, registered = true): HaltInput {
  return { marketId: market(n), poolId: pool(n), eventStatus, onChain: { registered, paused } };
}

void describe("review F-8 — planHalts", () => {
  void it("pauses a registered, unpaused pool whose game is final, cancelled or postponed", () => {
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
      [market(1), market(2), market(5)],
    );
  });
});

const candidate = (n: number, eventStatus: string): HaltCandidate => ({
  marketId: market(n),
  poolId: pool(n),
  eventStatus,
});

/** The registry as a stolen keeper key left it: game over, state LIVE
 *  again, unpaused; `operator()` answers `operator`. */
function registry(operator: `0x${string}`, paused = false) {
  return {
    readContract: (args: { functionName: string }) =>
      Promise.resolve(
        (args.functionName === "operator"
          ? operator
          : { registered: true, paused, eventState: 1 }) as never,
      ),
  };
}

function recordingWriter() {
  const sent: ContractCall[] = [];
  const writer: MarketWriter = {
    address: OPERATOR,
    kind: "circle",
    send: (call) => {
      sent.push(call);
      return Promise.resolve(pool(1000));
    },
  };
  return { sent, writer };
}

void describe("review F-8 — runHaltWatchdog", () => {
  void it("the operator pauses a pool a keeper write reopened after the final", async () => {
    const { sent, writer } = recordingWriter();
    const r = await runHaltWatchdog(NO_DB, ARC_CHAIN_ID, {
      writer,
      client: registry(OPERATOR) as never,
      candidates: () => Promise.resolve([candidate(1, "final"), candidate(2, "in_progress")]),
    });
    assert.ok(typeof r === "object");
    assert.deepEqual(r.txHashes, [pool(1000)]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.functionName, "setPaused");
    assert.deepEqual(sent[0]?.args, [pool(1), true]);
  });

  void it("without the operator signer it signs nothing and reports disabled", async () => {
    const r = await runHaltWatchdog(NO_DB, ARC_CHAIN_ID, {
      writer: null,
      client: registry(OPERATOR) as never,
      candidates: () => Promise.resolve([candidate(1, "final")]),
    });
    assert.equal(r, "disabled (no operator signer)");
  });

  void it("a signer that is not the registry operator sends nothing", async () => {
    const { sent, writer } = recordingWriter();
    const r = await runHaltWatchdog(NO_DB, ARC_CHAIN_ID, {
      writer,
      client: registry(market(7)) as never,
      candidates: () => Promise.resolve([candidate(1, "final")]),
    });
    assert.equal(r, "disabled (signer is not the registry operator)");
    assert.equal(sent.length, 0);
  });

  void it("an already-paused pool is left alone", async () => {
    const { sent, writer } = recordingWriter();
    const r = await runHaltWatchdog(NO_DB, ARC_CHAIN_ID, {
      writer,
      client: registry(OPERATOR, true) as never,
      candidates: () => Promise.resolve([candidate(1, "final")]),
    });
    assert.ok(typeof r === "object");
    assert.equal(sent.length, 0);
  });

  void it("one failed read skips only that pool", async () => {
    const { sent, writer } = recordingWriter();
    const client = {
      readContract: (args: { functionName: string; args?: readonly unknown[] }) =>
        args.functionName === "operator"
          ? Promise.resolve(OPERATOR as never)
          : args.args?.[0] === pool(1)
            ? Promise.reject(new Error("rpc 429"))
            : Promise.resolve({ registered: true, paused: false } as never),
    };
    const r = await runHaltWatchdog(NO_DB, ARC_CHAIN_ID, {
      writer,
      client: client as never,
      candidates: () => Promise.resolve([candidate(1, "final"), candidate(2, "final")]),
    });
    assert.ok(typeof r === "object");
    assert.equal(r.paused, 1);
    assert.deepEqual(sent[0]?.args, [pool(2), true]);
    assert.equal(r.failures.length, 1);
  });

  void it("pages when blocked with an unpaused finished pool, and when a pause fails", async () => {
    const pages: Alert[] = [];
    await runHaltWatchdog(NO_DB, ARC_CHAIN_ID, {
      writer: null,
      client: registry(OPERATOR) as never,
      candidates: () => Promise.resolve([candidate(1, "final")]),
      alert: (a) => pages.push(a),
    });
    const { writer } = recordingWriter();
    await runHaltWatchdog(NO_DB, ARC_CHAIN_ID, {
      writer,
      client: registry(market(7)) as never,
      candidates: () => Promise.resolve([candidate(1, "final")]),
      alert: (a) => pages.push(a),
    });
    const failing: MarketWriter = {
      address: OPERATOR,
      kind: "circle",
      send: () => Promise.reject(new Error("gas station exhausted")),
    };
    await runHaltWatchdog(NO_DB, ARC_CHAIN_ID, {
      writer: failing,
      client: registry(OPERATOR) as never,
      candidates: () => Promise.resolve([candidate(1, "final")]),
      alert: (a) => pages.push(a),
    });
    assert.deepEqual(
      pages.map((p) => [p.id, p.severity]),
      [
        ["halt_watchdog_blocked", "critical"],
        ["halt_watchdog_blocked", "critical"],
        ["halt_watchdog_failed", "critical"],
      ],
    );
    assert.match(pages[2]?.detail ?? "", /gas station exhausted/);
  });

  void it("stays quiet when blocked but nothing finished is unpaused", async () => {
    const pages: Alert[] = [];
    await runHaltWatchdog(NO_DB, ARC_CHAIN_ID, {
      writer: null,
      client: registry(OPERATOR, true) as never,
      candidates: () => Promise.resolve([candidate(1, "final")]),
      alert: (a) => pages.push(a),
    });
    assert.deepEqual(pages, []);
  });
});
