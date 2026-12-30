/**
 * The Sports Agent on the shared agent loop (D-204): the route, events,
 * tools, confirmations, limits and records of `agent-chat.ts`, with the
 * rights gate always enforcing. The page gets every result whole and draws
 * it (`display: "card"`); the model gets one whole only when each of its
 * sources is cleared, and otherwise a view (`own-fields.ts`).
 *
 * Nothing about money is decided here. Every call goes through
 * `executeTool`, whose execution gate wants the confirmation the server
 * issued for the user's own words; what a confirmed action is run with is
 * read from the preview the user saw (`inputs.ts`), not from the model.
 */

import { waitUntil } from "@vercel/functions";
import { z } from "zod";
import { db as liveDb } from "../../db/client.ts";
import { outcomeUnknown } from "../agent/action-outcome.ts";
import { ExecutionRefusedError, isMoneyCall } from "../agent/execution-gate.ts";
import { checkNarrative } from "../agent/narrative-check.ts";
import { userFacingToolError } from "../agent/tool-error-text.ts";
import {
  type AgentChatEvent,
  type AgentLoopDeps,
  type AgentTurnParams,
  auditChatToolCall,
  confirmationStore,
  deferBackground,
  executeTool,
  getAnthropic,
  openAgentTurn,
  persistMessage,
  TOOLS,
} from "../agent-chat.ts";
import { daysAsked, EventQueue, OWN_WORDS, recordWithheld } from "../agent-infra/chat-page.ts";
import { createGatedModel } from "../agent-infra/gated-model.ts";
import { type NeutralTool, runTurn } from "../agent-infra/tool-loop.ts";
import type { UsageRecorder } from "../agent-infra/usage-recorder.ts";
import { databaseUsageRecorder } from "../agent-infra/usage-store.ts";
import { type WithheldTool, withheldSummary } from "../agent-infra/withholding.ts";
import { checkFaithfulness } from "../assistant/faithful.ts";
import { assistantProvider, type StoppableClient } from "../assistant/model-provider.ts";
import { problemHints } from "../assistant/problem-hints.ts";
import { ruleProblems } from "../assistant/rules.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import { CLEARED_NFL_TOOLS } from "../cleared/nfl-read.ts";
import { executeResearchTool, LEAGUE_READ_NAMES, RESEARCH_TOOLS } from "../research-chat.ts";
import { CARDS_ONLY, DECLINED, NO_CARDS } from "../home-chat/run.ts";
import { homeClock } from "../home-chat/prompt.ts";
import { sourcesOfTool } from "../inference-gate/provenance.ts";
import { logger } from "../logger.ts";
import { counters } from "../metrics.ts";
import { socialConnected } from "../social/production.ts";
import { loadSession, type Session, type StoredTurn } from "./history.ts";
import { confirmedArgs, type Lookups, NotResolved, specOf, toolArgs } from "./inputs.ts";
import { productionLookups } from "./lookups.ts";
import { ownFieldsOf } from "./own-fields.ts";
import { idsIn, type NamedGame, namesOf } from "./named.ts";
import { SPORTS_AGENT_SYSTEM, turnText } from "./prompt.ts";

const MAX_ROUNDS = 8;
const MAX_TOOL_CALLS = 16;
/** Longer than a trade's own wait for its receipt (60 s) and the reads around it. */
const TOOL_TIMEOUT_MS = 150_000;
/** The function is ended at 300 seconds: the rest is for storing the turn. */
const TURN_TIMEOUT_MS = 240_000;

/** What the agent does, beside the money calls the execution gate guards. */
const OTHER_ACTIONS: ReadonlySet<string> = new Set(["mantua_paper_trade", "manage_wallet"]);
export const isAction = (tool: string): boolean => isMoneyCall(tool, {}) || OTHER_ACTIONS.has(tool);

export const PREVIEW_GONE =
  "The preview you confirmed can no longer be read, so nothing was done. Ask for it again.";
export const ACTION_ASKED =
  "Something was asked for in this turn: its card above says how it ended. Check it before you ask again.";
export const NOT_CONFIRMED =
  "Mantua could not confirm whether this went through. Look at your portfolio and activity before you ask for it again.";
export const READ_FAILED = "This read did not work just now, so it returned nothing.";
export const BAD_ARGS =
  "Nothing was read: the arguments do not fit this tool's schema. Correct them and call it again.";
const STOPPED =
  "The agent stopped before it could answer. Any results it read are shown above. Please try again.";
const UNAVAILABLE = "The agent is temporarily unavailable. Please try again later.";

/** Words of the product that no result has to hold. */
const PRODUCT_WORDS = [
  ...OWN_WORDS,
  "USDC",
  "EURC",
  "Arc",
  "Confirm",
  "Press Confirm",
  "Tap Confirm",
  "Click Confirm",
  "Confirm button",
  "Approve",
  "YES",
  "Portfolio",
  "Polymarket",
  "Kalshi",
  "nflverse",
  "The Odds API",
  "Draw",
];

export interface SportsAgentDeps extends Omit<AgentLoopDeps, "client" | "loadHistory"> {
  client?: StoppableClient;
  usage?: UsageRecorder;
  loadSession?: (sessionId: string) => Promise<Session>;
  lookups?: Lookups;
  names?: (...values: readonly unknown[]) => Promise<NamedGame[]>;
  /** The reads on cleared data. */
  research?: (name: string, input: unknown, now: number) => Promise<unknown>;
  /** The reads on leagues other than the NFL (`research-chat.ts`). */
  leagueRead?: (name: string, input: Record<string, unknown>) => Promise<unknown>;
  record?: (withheld: readonly WithheldTool[], now: number) => void;
  now?: () => number;
}

/** Previews of a game, whose card has to say which one before it is confirmed. */
const PREVIEWS: ReadonlySet<string> = new Set([
  "mantua_simulate_trade",
  "mantua_simulate_basket",
  "mantua_preview_action",
]);
/** @returns whether every game and market of the values has its name */
function allNamed(named: readonly NamedGame[], ...values: readonly unknown[]): boolean {
  const ids = idsIn(...values);
  return (
    ids.games.every((id) => named.some((n) => n.providerEventId === id)) &&
    ids.markets.every((id) => named.some((n) => n.marketId === id))
  );
}

/** What the page draws a card from, beside the result itself. */
type ToolResultEvent = Extract<AgentChatEvent, { type: "tool_result" }> & {
  display: "card";
  /** The games and markets the result is about, by name. */
  named?: NamedGame[];
  /** It was sent, and whether it went through is not known yet. */
  outcomeUnknown?: true;
};
type Step = StoredTurn["steps"][number];

const cleared = (name: string) => CLEARED_NFL_TOOLS.find((t) => t.name === name);
/**
 * The home chat's reads on leagues other than the NFL, offered here too: the
 * agent's own reads know the NFL alone. One the agent already has under the
 * same name stays the agent's.
 */
const LEAGUE_READS = RESEARCH_TOOLS.filter(
  (t) => LEAGUE_READ_NAMES.includes(t.name) && !TOOLS.some((own) => own.name === t.name),
);
const isLeagueRead = (name: string): boolean => LEAGUE_READS.some((t) => t.name === name);
const readCleared = (name: string, input: unknown, now: number): Promise<unknown> => {
  const tool = cleared(name);
  if (tool === undefined) throw new Error(`no such read: ${name}`);
  return tool.run(liveDb, input, now);
};

/** One turn, streamed. The same parameters and events as `runAgentChat`. */
export async function* runSportsAgent(
  params: AgentTurnParams,
  deps: SportsAgentDeps = {},
): AsyncGenerator<AgentChatEvent> {
  const { privyUserId, walletAddress, message } = params;
  const chainId = params.chainId ?? ARC_CHAIN_ID;
  const now = deps.now ?? Date.now;
  const execute = deps.execute ?? executeTool;
  const audit = deps.audit ?? auditChatToolCall;
  const persist = deps.persist ?? persistMessage;
  const research = deps.research ?? readCleared;
  const leagueRead = deps.leagueRead ?? executeResearchTool;
  const { client: given, usage: _usage, ...shared } = deps;

  const opened = await openAgentTurn(params, shared);
  if (opened.sessionId !== undefined) yield { type: "session", sessionId: opened.sessionId };
  if (!opened.ok) {
    yield { type: "error", message: opened.error };
    return;
  }
  const { sessionId, mode, agentWallet, turn: ctx } = opened;
  const session = await (deps.loadSession ?? loadSession)(sessionId);
  await persist({ sessionId, role: "user", content: message });

  const names = async (...values: readonly unknown[]): Promise<NamedGame[]> => {
    try {
      return await (deps.names ?? ((...v) => namesOf(liveDb, ...v)))(...values);
    } catch (err) {
      logger.warn({ err }, "sports agent: the games of a result were not named");
      return [];
    }
  };
  const find = deps.lookups ?? productionLookups(privyUserId, chainId);
  const events = new EventQueue<AgentChatEvent>();
  const steps: Step[] = [];
  /** Calls the page saw start and has not seen end. */
  const open = new Map<string, string>();
  const client: StoppableClient = given ?? {
    create: (p, options) => getAnthropic().messages.create(p, options),
  };
  const usage =
    deps.usage ??
    databaseUsageRecorder(liveDb, {
      surface: "sports_agent",
      now: Date.now,
      log: (line) => {
        logger.error(line, "sports agent: a model usage record was not stored");
      },
    });

  /** What the tool is run with, from what the model wrote and what the user confirmed. */
  const resolved = async (name: string, raw: Record<string, unknown>) => {
    if (cleared(name) !== undefined || isLeagueRead(name)) return raw;
    const c = ctx.confirmation;
    if (c?.preview.tool === name && raw["confirmationId"] === c.confirmationId) {
      const args = confirmedArgs(c, session.steps);
      if (args === null) throw new NotResolved(PREVIEW_GONE);
      return args;
    }
    const args = await toolArgs(name, raw, find);
    // One the model wrote for another call is refused by the gate, as it always was.
    return raw["confirmationId"] === undefined
      ? args
      : { ...args, confirmationId: raw["confirmationId"] };
  };

  const neutral = (spec: ReturnType<typeof specOf>): NeutralTool => {
    const { name } = spec;
    const action = isAction(name);
    return {
      ...spec,
      kind: action ? "action" : "read",
      // Each tool checks its own input, as in the existing chat.
      input: z.record(z.string(), z.unknown()),
      external: true,
      ...(sourcesOfTool(name)?.length === 0 ? { ownRecords: true as const } : {}),
      run: async (input, { resultId, signal, broke, unsaid }) => {
        const raw = input as Record<string, unknown>;
        const at = { id: resultId, tool: name };
        // How a paper trade ends says whether a game was found and priced.
        if (name === "mantua_paper_trade") unsaid();
        open.set(resultId, name);
        events.push({ type: "tool_start", ...at, args: raw });
        let args: Record<string, unknown> = raw;
        let began = false;
        const kept = (rest: { ok: true; data: unknown } | { ok: false; error: string }) => {
          deferBackground(
            audit({ walletAddress: agentWallet.address, chainId, tool: name, args, mode, ...rest }),
          );
        };
        try {
          args = await resolved(name, raw);
          // Its time ran out before it began: an action must not start now.
          if (signal.aborted)
            throw new Error("This took too long, so nothing was done. Please ask again.");
          began = true;
          const data =
            cleared(name) !== undefined
              ? await research(name, args, now())
              : isLeagueRead(name)
                ? await leagueRead(name, args)
                : await execute(privyUserId, walletAddress, name, args, message, chainId, ctx);
          kept({ ok: true, data });
          steps.push({ tool: name, args: raw, ok: true, data });
          open.delete(resultId);
          const named = await names(args, data);
          // The card then offers no Confirm, and a typed "confirm" must find nothing either.
          if (PREVIEWS.has(name) && !allNamed(named, args, data))
            await (deps.store ?? confirmationStore).clearPreview(sessionId);
          const shown: ToolResultEvent = {
            type: "tool_result",
            ...at,
            ok: true,
            data,
            display: "card",
            named,
          };
          events.push(shown);
          return data;
        } catch (err) {
          const raised = err instanceof Error ? err.message : String(err);
          if (err instanceof ExecutionRefusedError)
            counters.inc(`agent.funnel.refused.${err.code}`);
          kept({ ok: false, error: raised });
          // The screen gets a plain sentence; the raw failure stays in the audit row and the log.
          const unknown = action && began && outcomeUnknown(err);
          const error = unknown ? NOT_CONFIRMED : userFacingToolError(raised);
          steps.push({ tool: name, args: raw, ok: false, error });
          open.delete(resultId);
          const failed: ToolResultEvent = {
            type: "tool_result",
            ...at,
            ok: false,
            error,
            display: "card",
            named: await names(args),
            ...(unknown ? { outcomeUnknown: true } : {}),
          };
          events.push(failed);
          logger.warn({ err, tool: name }, "sports agent: a tool failed");
          // That no game was found is the schedule's to say: the model is told
          // no difference between that and any other result.
          if (err instanceof NotResolved && !action) return { error };
          if (!action) {
            broke();
            // An error's words are nobody's figures, and may hold anything: the page has them.
            if (sourcesOfTool(name)?.length !== 0)
              throw new Error(err instanceof z.ZodError ? BAD_ARGS : READ_FAILED, { cause: err });
          }
          throw new Error(error, { cause: err });
        }
      },
    };
  };

  const tools = [
    ...CLEARED_NFL_TOOLS.map((t) => {
      const inputSchema: Record<string, unknown> = { ...z.toJSONSchema(t.input) };
      delete inputSchema["$schema"];
      return neutral({ name: t.name, description: t.description, inputSchema });
    }),
    ...TOOLS.filter((t) => t.name !== "mantua_social_posts" || socialConnected()).map((t) =>
      neutral(specOf(t)),
    ),
    ...LEAGUE_READS.map((t) =>
      neutral({ name: t.name, description: t.description ?? "", inputSchema: t.input_schema }),
    ),
  ];

  const left = new AbortController();
  /** Something was not given to the model, so a failing answer is not quoted back to it. */
  let partly = false;
  let hints: string[] = [];
  const ran = new Set<string>();

  const run = async (): Promise<void> => {
    const about = turnText(ctx, session.steps);
    const clock = homeClock(new Date(now()));
    const turn = await runTurn({
      model: createGatedModel({ primary: assistantProvider(client), usage }),
      tools,
      system: SPORTS_AGENT_SYSTEM,
      context: `${about}\n${clock}`,
      message,
      history: session.history,
      maxRounds: MAX_ROUNDS,
      maxToolCalls: MAX_TOOL_CALLS,
      maxOutputTokens: 4_000,
      toolTimeoutMs: TOOL_TIMEOUT_MS,
      turnTimeoutMs: TURN_TIMEOUT_MS,
      signal: left.signal,
      sameToolsOnRewrite: true,
      // The execution gate decides on money. Here: the same call runs once.
      authorizeAction: ({ tool, input }) => {
        const call = JSON.stringify([tool, input]);
        if (ran.has(call)) return false;
        ran.add(call);
        return true;
      },
      ownFields: ({ tool, output, failed }) => ownFieldsOf(tool, output, failed),
      // The problems quote the model's own words; with anything withheld they are counted, not quoted.
      rewriteRequest: (problems, withheld) =>
        `[Mantua check] Your answer was not shown: ${
          withheld.length === 0 && !partly
            ? problems.join("; ")
            : hints.join("; ") || "it could not be checked"
        }. Write it again without them, in two to four plain sentences. Do not call an action again. Do not mention this check.`,
      checkAnswer: (text, trace) => {
        partly = trace.some((t) => t.given !== undefined);
        const faithfulness = checkFaithfulness(text, [
          ...trace.filter((t) => t.given === undefined && !t.error).map((t) => t.output),
          ...trace.flatMap((t) => (t.given === undefined ? [] : [t.given.data])),
          {
            typed: [...session.typed, message],
            // Answers that went on had passed this check when they were written.
            earlier: session.history.filter((h) => h.role === "assistant").map((h) => h.content),
            own: PRODUCT_WORDS,
            pending: about,
            days: trace.flatMap((t) => daysAsked(t.input, now())),
            today: clock,
          },
        ]);
        const rules = ruleProblems(text, []);
        hints = problemHints(faithfulness, rules);
        return {
          problems: [
            ...faithfulness.unsupported.map((u) => `not in anything you were given: ${u.text}`),
            ...rules,
          ],
          faithfulness,
        };
      },
    });
    (deps.record ?? recordWithheld(liveDb, "sports_agent"))(withheldSummary(turn.viewed), now());
    for (const [id, tool] of open) {
      const late: ToolResultEvent = {
        type: "tool_result",
        id,
        tool,
        ok: false,
        display: "card",
        ...(isAction(tool)
          ? { error: NOT_CONFIRMED, outcomeUnknown: true }
          : { error: "This took too long. Please try again." }),
      };
      events.push(late);
    }

    const answered = turn.end === "answered";
    const shown = turn.trace.length > 0;
    const plain = answered
      ? turn.text
      : turn.end === "model_refused"
        ? DECLINED
        : ["not_checked", "round_limit", "cut_off", "time_limit"].includes(turn.end)
          ? shown
            ? CARDS_ONLY
            : NO_CARDS
          : shown
            ? STOPPED
            : UNAVAILABLE;
    // An answer that is not the model's must not hide that something was done.
    const text = answered || turn.actions.length === 0 ? plain : `${plain} ${ACTION_ASKED}`;
    const failed = plain === STOPPED || plain === UNAVAILABLE;
    if (failed) logger.warn({ end: turn.end, attempts: turn.attempts }, "sports agent: no answer");
    events.push(failed ? { type: "error", message: text } : { type: "text", delta: text });

    const check = checkNarrative(
      failed ? "" : text,
      steps.filter((s) => s.ok).map((s) => s.data),
      new Date(now()),
    );
    if (!check.ok) counters.inc("agent.narrative_check.failed");
    events.push({ type: "narrative_check", ...check });

    const stored: StoredTurn = {
      loop: "shared",
      given: [
        ...new Set([
          ...session.given,
          ...turn.trace
            .filter((t) => t.given === undefined)
            .flatMap((t) => sourcesOfTool(t.tool) ?? ["unknown"]),
        ]),
      ],
      steps,
    };
    await persist({ sessionId, role: "assistant", content: text, parsedIntent: stored });
    logger.info(
      { end: turn.end, mode: turn.mode, tools: turn.trace.length, usage: turn.usage },
      "sports agent turn",
    );
  };

  let fault: unknown;
  const running = run()
    .catch((e: unknown) => {
      fault = e;
    })
    .finally(() => {
      events.end();
    });
  try {
    yield* events.read();
  } finally {
    // The reader left, or the stream is over: nothing more is started. What runs is recorded.
    left.abort();
    waitUntil(running);
  }
  await running;
  if (fault !== undefined) throw fault instanceof Error ? fault : new Error("sports agent failed");
  yield { type: "done" };
}
