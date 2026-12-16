import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeFunctionData } from "viem";

import { RESOLVER_CONTRACT_ABI } from "../markets-contracts.ts";
import {
  type CircleResolutionDeps,
  CircleSignerNotAuthorizedError,
  circleResolutionSubmitter,
  confirmLatency,
  signerReadiness,
} from "./circle-resolution-signer.ts";
import type { ResolutionAuthorization } from "./resolution-criteria.ts";

const WALLET = "0x1111111111111111111111111111111111111111" as const;
const RESOLVER = "0x448e000000000000000000000000000000005281" as const;
const OPERATOR = "0x4ef8000000000000000000000000000000012c3a";
const MARKET = `0x${"ab".repeat(32)}` as const;

function fake(over: Partial<CircleResolutionDeps> & { signer?: string; reverts?: boolean } = {}) {
  const calls = { reads: 0, sims: [] as string[], creates: [] as { to: string; data: string }[] };
  let signer = over.signer ?? WALLET.toUpperCase().replace("0X", "0x");
  const deps: CircleResolutionDeps = {
    address: WALLET,
    resolver: RESOLVER,
    readSigner: () => {
      calls.reads++;
      return Promise.resolve(signer);
    },
    simulate: (fn) => {
      calls.sims.push(fn);
      return over.reverts ? Promise.reject(new Error("revert")) : Promise.resolve();
    },
    create: (to, data) => {
      calls.creates.push({ to, data });
      return Promise.resolve({ id: `circle-${String(calls.creates.length)}` });
    },
    awaitReceipt: (id) => Promise.resolve({ txHash: `0xhash-${id}` }),
    ...over,
  };
  return { deps, calls, setSigner: (s: string) => (signer = s) };
}

const auth = { marketId: MARKET, outcome: 1 } as unknown as ResolutionAuthorization;

void describe("Circle settlement signer (D-187)", () => {
  void it("resolves through Circle, to the Resolver only, after a simulation", async () => {
    const { deps, calls } = fake();
    const s = circleResolutionSubmitter(deps);
    assert.equal(await s.resolve(auth), "0xhash-circle-1");
    assert.deepEqual(calls.sims, ["resolve"]);
    assert.equal(calls.creates.length, 1);
    assert.equal(calls.creates[0]?.to, RESOLVER);
    const decoded = decodeFunctionData({
      abi: RESOLVER_CONTRACT_ABI,
      data: calls.creates[0]?.data as `0x${string}`,
    });
    assert.equal(decoded.functionName, "resolve");
    assert.deepEqual(decoded.args, [MARKET, 1]);
    assert.equal(s.signerAddress(), WALLET);
  });

  void it("refuses every call before setSigner, without sending anything", async () => {
    const { deps, calls } = fake({ signer: OPERATOR });
    const s = circleResolutionSubmitter(deps);
    await assert.rejects(s.resolve(auth), CircleSignerNotAuthorizedError);
    await assert.rejects(s.void(MARKET), CircleSignerNotAuthorizedError);
    // a refused freeze is a configuration fault, not "already frozen"
    await assert.rejects(s.freeze(MARKET), CircleSignerNotAuthorizedError);
    assert.equal(calls.creates.length, 0);
    assert.equal(calls.sims.length, 0);
  });

  void it("goes through on the first call after setSigner, then stops re-reading", async () => {
    const { deps, calls, setSigner } = fake({ signer: OPERATOR });
    const s = circleResolutionSubmitter(deps);
    await assert.rejects(s.void(MARKET));
    setSigner(WALLET);
    await s.void(MARKET);
    await s.void(MARKET);
    assert.equal(calls.reads, 2);
    assert.equal(calls.creates.length, 2);
  });

  void it("sends nothing when the simulation reverts; a reverting freeze is a no-op", async () => {
    const { deps, calls } = fake({ reverts: true });
    const s = circleResolutionSubmitter(deps);
    await assert.rejects(s.resolve(auth), /revert/);
    assert.equal(await s.freeze(MARKET), null);
    assert.equal(calls.creates.length, 0);
  });

  void it("never reports success without a receipt", async () => {
    const { deps } = fake({ awaitReceipt: () => Promise.reject(new Error("timeout")) });
    await assert.rejects(circleResolutionSubmitter(deps).void(MARKET), /timeout/);
  });
});

void describe("Circle signer readiness and latency", () => {
  void it("is ready only when configured, Circle's own and set on the Resolver", () => {
    const base = {
      walletId: "w",
      envAddress: WALLET,
      circleAddress: WALLET.toUpperCase().replace("0X", "0x"),
      resolverSigner: WALLET,
    };
    assert.deepEqual(signerReadiness(base), { ready: true, problems: [] });
    assert.match(
      signerReadiness({ ...base, resolverSigner: OPERATOR }).problems.join(),
      /setSigner/,
    );
    assert.match(
      signerReadiness({ ...base, circleAddress: OPERATOR }).problems.join(),
      /not the Circle wallet's address/,
    );
    assert.equal(signerReadiness({ ...base, walletId: undefined }).ready, false);
  });

  void it("times create to first confirmation, skipping unconfirmed rows", () => {
    const t = (s: number) => new Date(Date.UTC(2026, 11, 16, 0, 0, s)).toISOString();
    const lat = confirmLatency([
      { createDate: t(0), firstConfirmDate: t(4) },
      { createDate: t(0), firstConfirmDate: t(2) },
      { createDate: t(0), firstConfirmDate: t(10) },
      { createDate: t(0) },
    ]);
    assert.deepEqual(lat, { n: 3, medianS: 4, p90S: 10, maxS: 10 });
    assert.equal(confirmLatency([]), null);
  });
});
