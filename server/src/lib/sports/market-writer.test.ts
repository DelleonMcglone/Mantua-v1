import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeFunctionData, parseAbi } from "viem";

import {
  type CircleWriterDeps,
  SeederTargetRefusedError,
  circleMarketWriter,
  rawKeyMarketWriter,
} from "./market-writer.ts";

const SEEDER = "0x2222222222222222222222222222222222222222" as const;
const FACTORY = "0x52e8c370ff772408b925f8524f49bfd1b96beb93" as const;
const ABI = parseAbi([
  "function createMarketIfAbsent(bytes32 marketId, uint64 startsAt, string label)",
]);
const ID = `0x${"ab".repeat(32)}` as const;
const call = {
  address: FACTORY,
  abi: ABI,
  functionName: "createMarketIfAbsent",
  args: [ID, 1_800_000_000n, "Bills to win"],
};

function circle(over: Partial<CircleWriterDeps> = {}) {
  const log: string[] = [];
  const sent: { to: string; data: string }[] = [];
  const deps: CircleWriterDeps = {
    address: SEEDER,
    allowTarget: (a) => a.toLowerCase() === FACTORY,
    simulate: () => {
      log.push("simulate");
      return Promise.resolve();
    },
    create: (to, data) => {
      log.push("create");
      sent.push({ to, data });
      return Promise.resolve({ id: "c-1" });
    },
    awaitReceipt: () => {
      log.push("receipt");
      return Promise.resolve({ txHash: "0xfeed" });
    },
    ...over,
  };
  return { writer: circleMarketWriter(deps), log, sent };
}

void describe("market writer (key separation)", () => {
  void it("Circle: simulates, sends the encoded call to the target, waits for the receipt", async () => {
    const { writer, log, sent } = circle();
    assert.equal(await writer.send(call), "0xfeed");
    assert.deepEqual(log, ["simulate", "create", "receipt"]);
    assert.equal(sent[0]?.to, FACTORY);
    const d = decodeFunctionData({ abi: ABI, data: sent[0]?.data as `0x${string}` });
    assert.deepEqual(d.args, call.args);
    assert.equal(writer.address, SEEDER);
    assert.equal(writer.kind, "circle");
  });

  void it("Circle: refuses a target outside the markets contracts, before anything else", async () => {
    const { writer, log } = circle();
    await assert.rejects(
      writer.send({ ...call, address: "0x000000000000000000000000000000000000dEaD" }),
      SeederTargetRefusedError,
    );
    assert.deepEqual(log, []);
  });

  void it("Circle: a reverting simulation sends nothing; a failed receipt is not success", async () => {
    const reverting = circle({ simulate: () => Promise.reject(new Error("revert")) });
    await assert.rejects(reverting.writer.send(call), /revert/);
    assert.deepEqual(reverting.log, []);
    const failing = circle({ awaitReceipt: () => Promise.reject(new Error("FAILED")) });
    await assert.rejects(failing.writer.send(call), /FAILED/);
  });

  void it("raw key: simulate, write, wait — in that order", async () => {
    const log: string[] = [];
    const writer = rawKeyMarketWriter({
      address: SEEDER,
      simulate: () => (log.push("simulate"), Promise.resolve({ req: 1 })),
      write: () => (log.push("write"), Promise.resolve("0xabc")),
      waitForReceipt: () => (log.push("receipt"), Promise.resolve()),
    });
    assert.equal(await writer.send(call), "0xabc");
    assert.deepEqual(log, ["simulate", "write", "receipt"]);
    assert.equal(writer.kind, "raw-key");
  });
});
