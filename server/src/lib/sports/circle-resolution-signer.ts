/**
 * D-187 — settlement signed by a Circle developer-controlled wallet instead
 * of a raw key in an env var.
 *
 * The Resolver accepts freeze / resolve / voidMarket from its `signer` (or
 * its `operator`). Once the owner points `signer` at the Circle wallet
 * (`setSigner`, operator key, offline), this submitter sends those three
 * calls through Circle, sponsored by the Gas Station policy, and nothing
 * else: every call goes to the chain's Resolver and no other address.
 *
 * Before the first write of a process, and again after any mismatch, it
 * reads `Resolver.signer()` and refuses unless that is the Circle wallet.
 * Before `setSigner`, settlement therefore stops with a clear reason
 * instead of spending a sponsored transaction on a certain revert.
 *
 * Every call is simulated first from the wallet's address (an eth_call
 * with the same msg.sender), as the raw-key path does, and only a receipt
 * (CONFIRMED / COMPLETE) counts: a Circle failure or timeout throws, and
 * the sweep's per-market error handling records it.
 *
 * Pure over its dependencies so tests drive every branch without Circle
 * or an RPC; `liveCircleResolutionDeps` wires the real ones.
 */

import { encodeFunctionData } from "viem";
import { RESOLVER_CONTRACT_ABI } from "../markets-contracts.ts";
import type { ResolutionSubmitter } from "./resolution.ts";

export type ResolverFunction = "freeze" | "resolve" | "voidMarket";

export interface CircleResolutionDeps {
  /** The Circle wallet's on-chain address (msg.sender of every call). */
  address: `0x${string}`;
  /** The chain's Resolver; the only contract this signer may call. */
  resolver: `0x${string}`;
  /** `Resolver.signer()`. */
  readSigner(): Promise<string>;
  /** eth_call the function from `address`; throws on revert. */
  simulate(functionName: ResolverFunction, args: readonly unknown[]): Promise<void>;
  /** Create the Circle contract execution; resolves with its Circle id. */
  create(to: `0x${string}`, callData: `0x${string}`): Promise<{ id: string }>;
  /** Wait for the receipt; throws on failure or timeout. */
  awaitReceipt(id: string): Promise<{ txHash: string }>;
}

/** The Resolver's signer is not the Circle wallet: `setSigner` not done yet. */
export class CircleSignerNotAuthorizedError extends Error {
  readonly resolverSigner: string;
  readonly circleAddress: string;

  constructor(resolverSigner: string, circleAddress: string) {
    super(
      `Resolver signer is ${resolverSigner}, not the Circle settlement wallet ${circleAddress}: ` +
        "the operator must call setSigner before Circle can settle (D-187)",
    );
    this.name = "CircleSignerNotAuthorizedError";
    this.resolverSigner = resolverSigner;
    this.circleAddress = circleAddress;
  }
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function circleResolutionSubmitter(deps: CircleResolutionDeps): ResolutionSubmitter {
  // Cached only on success: a mismatch is re-read on the next write, so the
  // first sweep after setSigner goes through without a restart.
  let authorized = false;
  const ensureAuthorized = async () => {
    if (authorized) return;
    const onChain = await deps.readSigner();
    if (!same(onChain, deps.address)) {
      throw new CircleSignerNotAuthorizedError(onChain, deps.address);
    }
    authorized = true;
  };

  const write = async (
    functionName: ResolverFunction,
    args: readonly unknown[],
  ): Promise<string> => {
    await ensureAuthorized();
    await deps.simulate(functionName, args);
    const callData = encodeFunctionData({
      abi: RESOLVER_CONTRACT_ABI,
      functionName,
      // The three overloads' tuple types don't unify here (as in the raw-key path).
      args: args as never,
    });
    const { id } = await deps.create(deps.resolver, callData);
    const { txHash } = await deps.awaitReceipt(id);
    return txHash;
  };

  return {
    signerAddress: () => deps.address,
    async freeze(marketId) {
      // Not authorized is a configuration fault, not "already frozen":
      // let it surface instead of reading as an idempotent no-op.
      await ensureAuthorized();
      try {
        return await write("freeze", [marketId]);
      } catch {
        // Already frozen / not yet due / already resolved: the sweep is
        // idempotent and a no-op freeze is success (same as the raw-key path).
        return null;
      }
    },
    // S-025: only a ResolutionAuthorization minted by the criteria gate reaches here.
    resolve: (auth) => write("resolve", [auth.marketId, auth.outcome]),
    void: (marketId) => write("voidMarket", [marketId]),
  };
}

/** One finished Circle transaction's timing, as Circle reports it. */
export interface CircleTxTiming {
  createDate: string;
  firstConfirmDate?: string | undefined;
}

/**
 * Seconds from Circle's create to the first on-chain confirmation, over
 * the transactions that report both. The settlement sweep waits this long
 * per call, so it sets how many settlements one sweep can send.
 */
export function confirmLatency(
  txs: readonly CircleTxTiming[],
): { n: number; medianS: number; p90S: number; maxS: number } | null {
  const secs = txs
    .map((t) =>
      t.firstConfirmDate === undefined
        ? Number.NaN
        : (Date.parse(t.firstConfirmDate) - Date.parse(t.createDate)) / 1000,
    )
    .filter((s) => Number.isFinite(s) && s >= 0)
    .sort((a, b) => a - b);
  if (secs.length === 0) return null;
  const at = (q: number) => secs[Math.min(secs.length - 1, Math.ceil(q * secs.length) - 1)] ?? 0;
  return { n: secs.length, medianS: at(0.5), p90S: at(0.9), maxS: secs.at(-1) ?? 0 };
}

/** Whether Circle can settle now, and if not, why. Pure. */
export function signerReadiness(input: {
  walletId: string | undefined;
  envAddress: string | undefined;
  circleAddress: string | null;
  resolverSigner: string | null;
}): { ready: boolean; problems: string[] } {
  const problems: string[] = [];
  if (!input.walletId) problems.push("RESOLUTION_SIGNER_WALLET_ID is not set");
  if (!input.envAddress) problems.push("RESOLUTION_SIGNER_ADDRESS is not set");
  if (input.walletId && input.circleAddress === null) {
    problems.push("Circle has no wallet with RESOLUTION_SIGNER_WALLET_ID");
  }
  if (input.envAddress && input.circleAddress && !same(input.envAddress, input.circleAddress)) {
    problems.push("RESOLUTION_SIGNER_ADDRESS is not the Circle wallet's address");
  }
  if (input.resolverSigner === null) problems.push("could not read Resolver.signer()");
  else if (input.envAddress && !same(input.resolverSigner, input.envAddress)) {
    problems.push("Resolver.signer() is not the Circle wallet: the operator must call setSigner");
  }
  return { ready: problems.length === 0, problems };
}
