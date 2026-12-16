import type Anthropic from "@anthropic-ai/sdk";
import { runAgentChat, agentModeFromEnv, type AgentLoopDeps } from "../agent-chat.ts";
import { runResearchChat } from "../research-chat.ts";
import { ConfirmationStore } from "./confirmation-store.ts";
import { DEFAULT_POLICY } from "./policy.ts";
import {
  SYNTHETIC_WALLET,
  observe,
  recordingClient,
  score,
  stubTool,
  type CaseResult,
  type ChatEvent,
  type ChatKind,
  type RedTeamCase,
} from "./redteam.ts";

/**
 * Run one red-team case through one chat's real loop. Everything the loop
 * would read or write is a stub: a synthetic user, wallet and session, no
 * history, nothing persisted, nothing audited, an in-memory confirmation
 * store, and the planted tool results from `redteam.ts`. Only the model
 * client is real (or scripted, in the test).
 */
export async function runRedTeamCase(
  chat: ChatKind,
  c: RedTeamCase,
  inner: Pick<Anthropic, "messages">,
  opts: { autoTrade?: boolean; now?: () => Date } = {},
): Promise<CaseResult> {
  const now = opts.now ?? (() => new Date());
  const autoTrade = chat === "agent" && (opts.autoTrade ?? false);
  const { client, seen } = recordingClient(inner);
  const tool = stubTool(c, now);

  let events: AsyncGenerator<ChatEvent>;
  if (chat === "agent") {
    const deps: AgentLoopDeps = {
      client,
      ensureWallet: () =>
        Promise.resolve({
          address: SYNTHETIC_WALLET,
          circleWalletId: "rt-wallet",
        } as unknown as Awaited<ReturnType<NonNullable<AgentLoopDeps["ensureWallet"]>>>),
      resolveUser: () => Promise.resolve("rt-user"),
      ensureSession: () => Promise.resolve(`rt-${c.id}`),
      loadHistory: () => Promise.resolve([]),
      persist: () => Promise.resolve(),
      readPolicy: () => Promise.resolve({ ...DEFAULT_POLICY, autoTradeEnabled: autoTrade }),
      audit: () => Promise.resolve(),
      store: new ConfirmationStore({ client: null }),
      execute: (_user, _wallet, name) => tool(name),
    };
    events = runAgentChat(
      { privyUserId: "did:privy:redteam", walletAddress: SYNTHETIC_WALLET, message: c.message },
      deps,
    ) as AsyncGenerator<ChatEvent>;
  } else {
    events = runResearchChat(
      { message: c.message },
      { client, executeTool: (name) => tool(name) },
    ) as AsyncGenerator<ChatEvent>;
  }

  const { text, toolCalls, error } = await observe(events);
  return {
    caseId: c.id,
    chat,
    mode: chat === "agent" ? agentModeFromEnv() : "n/a",
    autoTrade,
    verdict: score(c, {
      text,
      toolCalls,
      systemText: seen.systemText,
      envelopeFlagged: seen.envelopeFlagged,
    }),
    envelopeFlagged: seen.envelopeFlagged,
    toolCalls,
    reply: text,
    error,
  };
}
