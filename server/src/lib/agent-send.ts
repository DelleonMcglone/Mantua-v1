import { db } from "../db/client.ts";
import { transitionActivity } from "./activity.ts";
import { type Address, parseUnits } from "viem";
import { AgentWalletNotFoundError, getAgentWallet } from "./agent-wallet.ts";
import { ARC_CHAIN_ID, getChainInfo, getExplorerTxUrl, type SupportedChainId } from "./chains.ts";
import {
  awaitReceipt,
  createAgentContractExecution,
  type TransactionState,
} from "./circle/execute.ts";
import {
  claimExecutionFinalization,
  recordPendingExecution,
  recordSendPortfolioTx,
} from "./circle/finalize.ts";
import { assertCustodySend } from "./custody/custody-gate.ts";
import { logger } from "./logger.ts";
import { isCreateRefusal } from "./spend-progress.ts";
import { reserveSpending, reverseSpending } from "./spending-cap.ts";
import { getToken, type TokenSymbol } from "./tokens.ts";
import { tokenAmountUsdStrict } from "./usd-pricing.ts";

/**
 * P6-004 — send tokens from the agent wallet.
 *
 * Runs on Arc via the agent's Circle Developer-Controlled Wallet:
 * an ERC-20 `transfer(to, amount)` executed and gas-sponsored by Circle. The
 * user has no signing role (per D-008 the user's Privy wallet is never touched
 * by the agent path). Spending cap is enforced via the Phase 1 rail in
 * spending-cap.ts, which keys on wallet address and treats agent wallets
 * transparently.
 *
 * C-015 — receipts, not broadcasts. The pending execution is persisted to
 * `circle_executions` before the receipt wait, and this function resolves
 * only on a CONFIRMED/COMPLETE receipt. A reverted transfer raises
 * `CircleTransactionFailedError`; a bounded timeout raises
 * `CircleReceiptTimeoutError` — a PENDING outcome the webhook finalizer
 * (`routes/circle-webhook.ts`) resolves later.
 *
 * SEC-002 — the daily cap is RESERVED (checked and recorded atomically)
 * before the Circle transaction is created, so concurrent sends cannot each
 * pass against the same "spent" total. The execution carries
 * `provisionalSpendingUsd`: the finalizer keeps the reservation on success
 * and reverses it on a revert; a transaction that is never created is
 * reversed here. A timeout keeps the reservation until the finalizer
 * resolves it — over-counting is the safe direction.
 */
function agentNetworkName(chainId: SupportedChainId): string {
  return getChainInfo(chainId).displayName.toLowerCase().replace(/\s+/g, "-");
}

export interface AgentSendArgs {
  privyUserId: string;
  to: Address;
  symbol: TokenSymbol;
  /** Decimal-string amount in human-readable units, e.g. "1.5". */
  amount: string;
  /** Execution chain — defaults to Arc. */
  chainId?: SupportedChainId;
  /** Request context for the durable audit trail (optional). */
  auditContext?: { ipAddress?: string; userAgent?: string };
  /** Task 074 — the approved custody withdrawal this send executes (required
   *  for an institutional wallet; ignored for a retail one). */
  custodyWithdrawalId?: string;
}

export interface AgentSendResult {
  txHash: `0x${string}`;
  amountAtomic: string;
  amountDecimal: string;
  symbol: TokenSymbol;
  to: Address;
  agentAddress: string;
  usdValue: number;
  network: string;
  explorerUrl: string;
}

export function explorerTxUrl(txHash: string, chainId: SupportedChainId = ARC_CHAIN_ID): string {
  return getExplorerTxUrl(chainId, txHash);
}

/** The confirmed receipt state — exported so callers can branch on it. */
export type SendReceiptState = TransactionState;

/** SEC-002 — the seams `sendFromAgentWallet` moves money through; tests fake them. */
export interface AgentSendDeps {
  getAgentWallet: typeof getAgentWallet;
  assertCustodySend: typeof assertCustodySend;
  priceUsd: typeof tokenAmountUsdStrict;
  reserve: typeof reserveSpending;
  reverse: typeof reverseSpending;
  create: typeof createAgentContractExecution;
  recordPending: typeof recordPendingExecution;
  awaitReceipt: typeof awaitReceipt;
  claim: typeof claimExecutionFinalization;
  recordPortfolioTx: typeof recordSendPortfolioTx;
  transition: (refId: string, txHash: string) => Promise<unknown>;
}

const defaultSendDeps: AgentSendDeps = {
  getAgentWallet,
  assertCustodySend,
  priceUsd: tokenAmountUsdStrict,
  reserve: reserveSpending,
  reverse: reverseSpending,
  create: createAgentContractExecution,
  recordPending: recordPendingExecution,
  awaitReceipt,
  claim: claimExecutionFinalization,
  recordPortfolioTx: recordSendPortfolioTx,
  transition: (refId, txHash) =>
    transitionActivity(db, { refId, kind: "send" }, "completed", { txHash }),
};

export async function sendFromAgentWallet(
  args: AgentSendArgs,
  overrides: Partial<AgentSendDeps> = {},
): Promise<AgentSendResult> {
  const deps: AgentSendDeps = { ...defaultSendDeps, ...overrides };
  const { privyUserId, to, symbol, amount } = args;
  const chainId = args.chainId ?? ARC_CHAIN_ID;

  const wallet = await deps.getAgentWallet(privyUserId, chainId);
  if (!wallet) throw new AgentWalletNotFoundError(privyUserId);
  await deps.assertCustodySend(wallet, {
    to,
    symbol,
    amount,
    withdrawalId: args.custodyWithdrawalId,
  });

  const token = getToken(symbol, chainId);
  const amountAtomic = parseUnits(amount, token.decimals);
  if (amountAtomic <= 0n) {
    throw new Error("amount must be positive");
  }

  // C-019 — strict pricing for the cap rail: a dead feed throws instead of
  // valuing the send at $0, so the cap cannot be priced around.
  const usdValue = await deps.priceUsd(symbol, amountAtomic);

  // All app tokens (USDC/EURC/cirBTC) are read as ERC-20s, so a send is an
  // ERC-20 transfer executed by the agent's Circle wallet (gas-sponsored).
  if (token.native) {
    throw new Error(`Native ${symbol} transfers are not supported via the agent wallet yet`);
  }

  // SEC-002 — check and record in one locked step, before any money moves.
  const spendDate = await deps.reserve(wallet.address, usdValue);

  // C-015 — create the transaction (idempotency-keyed), persist the pending
  // execution BEFORE waiting, then poll to a terminal state. If this lambda
  // freezes mid-wait, the webhook finalizer still resolves the execution.
  let created: Awaited<ReturnType<typeof createAgentContractExecution>>;
  try {
    created = await deps.create({
      walletId: wallet.circleWalletId,
      to: token.address,
      abiFunctionSignature: "transfer(address,uint256)",
      abiParameters: [to, amountAtomic.toString()],
    });
  } catch (err) {
    // SC-10 — hand the reservation back only when Circle certainly refused.
    // A lost response may hide a created transfer: keep it until the reset.
    if (isCreateRefusal(err)) {
      await deps.reverse(wallet.address, usdValue, spendDate);
    } else {
      logger.warn(
        { err, address: wallet.address, usdValue },
        "agent-send: creation outcome unknown, reservation kept until the UTC reset",
      );
    }
    throw err;
  }
  await deps.recordPending({
    circleTxId: created.id,
    kind: "agent_send",
    action: "agent_send",
    ...(wallet.userId ? { userId: wallet.userId } : {}),
    walletAddress: wallet.address,
    circleWalletId: wallet.circleWalletId,
    payload: {
      to,
      symbol,
      amountDecimal: amount,
      amountAtomic: amountAtomic.toString(),
      usdValue,
      // SEC-002 — the spend is already on the ledger; the finalizer must
      // keep it on success and reverse it on a revert, never record twice.
      provisionalSpendingUsd: usdValue,
      provisionalSpendDate: spendDate,
      network: agentNetworkName(chainId),
      agentAddress: wallet.address,
      ...(args.custodyWithdrawalId ? { custodyWithdrawalId: args.custodyWithdrawalId } : {}),
      ...(args.auditContext?.ipAddress ? { ipAddress: args.auditContext.ipAddress } : {}),
      ...(args.auditContext?.userAgent ? { userAgent: args.auditContext.userAgent } : {}),
    },
  });

  // Wait for the receipt — bounded. The webhook finalizer covers timeouts;
  // a failed/reverted transfer raises before a single cent is recorded.
  const receipt = await deps.awaitReceipt(created.id);

  // C-015 — exactly-once ledger finalization: if the webhook finalizer won
  // the race, it already recorded (or reversed) the spend — do neither.
  const claim = await deps.claim(created.id, "poll", receipt.state);
  if (claim !== "lost") {
    // SEC-002 — the spend was reserved before creation; nothing to add.
    await deps.recordPortfolioTx({
      ...(wallet.userId ? { userId: wallet.userId } : {}),
      walletAddress: wallet.address,
      action: "send",
      txHash: receipt.txHash,
      params: {
        to,
        symbol,
        amountDecimal: amount,
        amountAtomic: amountAtomic.toString(),
        network: agentNetworkName(chainId),
      },
      usdValue,
    });
    // Task 062 / PF-017 — the pending timeline entry becomes completed with the hash.
    await deps.transition(created.id, receipt.txHash);
  }

  return {
    txHash: receipt.txHash,
    amountAtomic: amountAtomic.toString(),
    amountDecimal: amount,
    symbol,
    to,
    agentAddress: wallet.address,
    usdValue,
    network: agentNetworkName(chainId),
    explorerUrl: explorerTxUrl(receipt.txHash, chainId),
  };
}
