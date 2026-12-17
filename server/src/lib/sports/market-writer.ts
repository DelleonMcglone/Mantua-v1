/**
 * Key separation, threat model steps 3–4 (owner, 2026-12-16): one way to
 * send a market contract call, whichever key sends it.
 *
 * The seeder creates markets, registers and opens their pools, seeds,
 * rebands and reclaims liquidity. It holds the operating USDC, so it is a
 * Circle developer-controlled wallet (SEEDER_WALLET_ID + SEEDER_ADDRESS)
 * rather than a key in an env var; it must also be the MarketStateRegistry
 * operator, because `registerPool` is operator-only. Without the Circle
 * seeder configured, the raw MARKET_SIGNER_PRIVATE_KEY path is used, as
 * before.
 *
 * Every send simulates the call from the sender's address first (a revert
 * throws before anything is sent) and resolves only on a confirmed
 * receipt. The Circle writer calls only targets `allowTarget` accepts.
 *
 * Pure over its dependencies; `liveCircleMarketWriter` and
 * `rawKeyMarketWriter` wire the real ones.
 */

import { type Abi, encodeFunctionData } from "viem";

export interface ContractCall {
  address: `0x${string}`;
  abi: Abi | readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
}

export interface MarketWriter {
  /** The address every call is sent from (msg.sender). */
  readonly address: `0x${string}`;
  readonly kind: "circle" | "raw-key";
  /** Simulate, send, wait for the receipt; resolves with the tx hash. */
  send(call: ContractCall): Promise<`0x${string}`>;
}

/**
 * D-189 — a send that failed, with the step it failed at, so the capital
 * engine knows what may have reached the chain:
 * - `simulate`: refused before anything was sent;
 * - `submit`: the transaction may or may not have been accepted;
 * - `receipt`: it was submitted and its outcome is unknown, or it failed.
 */
export type SendPhase = "simulate" | "submit" | "receipt";
export class MarketSendError extends Error {
  readonly phase: SendPhase;
  /** Circle transaction id or tx hash, when one was assigned. */
  readonly ref: string | null;
  override readonly cause: unknown;
  constructor(phase: SendPhase, cause: unknown, ref: string | null = null) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "MarketSendError";
    this.phase = phase;
    this.cause = cause;
    this.ref = ref;
  }
}

async function phase<T>(p: SendPhase, f: () => Promise<T>, ref: string | null = null): Promise<T> {
  try {
    return await f();
  } catch (err) {
    if (err instanceof MarketSendError || err instanceof SeederTargetRefusedError) throw err;
    throw new MarketSendError(p, err, ref);
  }
}

/** The Circle writer refused a target outside the seeder's contracts. */
export class SeederTargetRefusedError extends Error {
  readonly target: string;
  constructor(target: string) {
    super(`seeder refused to call ${target}: not one of the markets contracts`);
    this.name = "SeederTargetRefusedError";
    this.target = target;
  }
}

export interface CircleWriterDeps {
  address: `0x${string}`;
  /** Whether the seeder may call this address. */
  /** Review F-15 — the whole call (address and function), not just the
   *  address. */
  allowTarget(address: `0x${string}`, call: ContractCall): boolean;
  /** eth_call from `address`; throws on revert. */
  simulate(call: ContractCall): Promise<void>;
  create(to: `0x${string}`, callData: `0x${string}`): Promise<{ id: string }>;
  awaitReceipt(id: string): Promise<{ txHash: string }>;
}

export function circleMarketWriter(deps: CircleWriterDeps): MarketWriter {
  return {
    address: deps.address,
    kind: "circle",
    async send(call) {
      if (!deps.allowTarget(call.address, call)) {
        throw new SeederTargetRefusedError(call.address);
      }
      await phase("simulate", () => deps.simulate(call));
      const callData = encodeFunctionData({
        abi: call.abi as Abi,
        functionName: call.functionName,
        args: call.args ?? [],
      });
      const { id } = await phase("submit", () => deps.create(call.address, callData));
      const { txHash } = await phase("receipt", () => deps.awaitReceipt(id), `circle:${id}`);
      return txHash as `0x${string}`;
    },
  };
}

export interface RawKeyWriterDeps {
  address: `0x${string}`;
  /** Simulate from the key's account and return the prepared request. */
  simulate(call: ContractCall): Promise<unknown>;
  write(request: unknown): Promise<`0x${string}`>;
  waitForReceipt(hash: `0x${string}`): Promise<void>;
}

export function rawKeyMarketWriter(deps: RawKeyWriterDeps): MarketWriter {
  return {
    address: deps.address,
    kind: "raw-key",
    async send(call) {
      const request = await phase("simulate", () => deps.simulate(call));
      const hash = await phase("submit", () => deps.write(request));
      await phase("receipt", () => deps.waitForReceipt(hash), hash);
      return hash;
    },
  };
}
