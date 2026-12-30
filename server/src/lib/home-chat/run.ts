/**
 * The home chat on the shared agent loop (capability plan B4): the same
 * route, events and reads as `research-chat.ts`, with the rights gate always
 * enforcing. The page gets every result whole and draws it (`display:
 * "card"`); the model gets a result whole only when each of its sources is
 * cleared, and otherwise a fixed notice (`inference-gate/model-view.ts`).
 *
 * What the reader sees as an answer has passed its check: every figure and
 * name in it is in the question, or in what the model was given. When no
 * answer passes, Mantua's own sentence points to the cards.
 *
 * The browser keeps the conversation and sends it back. An earlier answer
 * cannot be told from one written with restricted data, so none is sent on;
 * the reader's own earlier messages are.
 */

import { waitUntil } from "@vercel/functions";
import { z } from "zod";
import { db as liveDb, type DB } from "../../db/client.ts";
import type { AgentChatEvent } from "../agent-chat.ts";
import { getAnthropic } from "../agent-chat.ts";
import { createGatedModel } from "../agent-infra/gated-model.ts";
import { type NeutralTool, runTurn } from "../agent-infra/tool-loop.ts";
import type { UsageRecorder } from "../agent-infra/usage-recorder.ts";
import { databaseUsageRecorder } from "../agent-infra/usage-store.ts";
import { logWithheld, type WithheldTool, withheldSummary } from "../agent-infra/withholding.ts";
import { checkFaithfulness } from "../assistant/faithful.ts";
import { assistantProvider, type StoppableClient } from "../assistant/model-provider.ts";
import { problemHints } from "../assistant/problem-hints.ts";
import { ruleProblems } from "../assistant/rules.ts";
import { WITHHELD_TEXT } from "../inference-gate/gate.ts";
import { sourcesOfTool } from "../inference-gate/provenance.ts";
import { logger } from "../logger.ts";
import { recordActivity } from "../ops-activity.ts";
import {
  executeResearchTool,
  RESEARCH_TOOLS,
  type ResearchHistoryTurn,
  UNFINISHED_LOOKUP,
} from "../research-chat.ts";
import { KNOWN_TEAM_NAMES } from "../sports/nfl-team-words.ts";
import { searchKnowledge } from "../support/knowledge.ts";
import { homeClock, HOME_SYSTEM } from "./prompt.ts";
import { stadiumWeather } from "./stadium-weather.ts";

const MAX_ROUNDS = 6;
const MAX_TOOL_CALLS = 10;
const TOOL_TIMEOUT_MS = 60_000;
const TURN_TIMEOUT_MS = 150_000;

export const CARDS_ONLY =
  "The results are shown above, exactly as Mantua holds them. I could not write a summary that passed Mantua's own accuracy check, so please read them directly.";
export const NO_CARDS =
  "I could not write an answer that passed Mantua's own accuracy check. Please ask again in other words.";
export const STOPPED =
  "The analyst stopped before it could answer. Any results it read are shown above. Please try again later.";
export const READ_FAILED = "This information is unavailable right now.";
export const DECLINED = "I can't help with that one. Ask me about a game, a team or a market.";

export interface HomeChatDeps {
  client?: StoppableClient;
  usage?: UsageRecorder;
  executeTool?: (name: string, input: Record<string, unknown>) => Promise<unknown>;
  weather?: typeof stadiumWeather;
  /** Keeps the evidence of what was withheld. */
  record?: (withheld: readonly WithheldTool[], now: number) => void;
  now?: () => number;
}

type ToolResultEvent = Extract<AgentChatEvent, { type: "tool_result" }> & { display?: "card" };

/** The log line of the turn, and one line a day on /ops/events that the gate is at work here. */
function recordWithheld(db: DB) {
  return (withheld: readonly WithheldTool[], now: number): void => {
    logWithheld("home_chat", withheld);
    if (withheld.length === 0) return;
    waitUntil(
      recordActivity(
        db,
        {
          about: "chat-withholding",
          key: new Date(now).toISOString().slice(0, 10),
          title: "The home chat runs on the agent infrastructure",
          happened: ["a customer's question read data that is not cleared for an AI model"],
          affects: ["nothing: the results were shown to the customer on the page"],
          mantuaDid: [
            "did not send those results to the model; each turn has a log line with its tools and sources",
          ],
        },
        now,
      ),
    );
  };
}

/** A push queue read as an async iterator: the loop runs while its events go out. */
class Events {
  private readonly items: AgentChatEvent[] = [];
  private wake: (() => void) | null = null;
  private ended = false;
  push(e: AgentChatEvent): void {
    this.items.push(e);
    this.wake?.();
  }
  end(): void {
    this.ended = true;
    this.wake?.();
  }
  async *read(): AsyncGenerator<AgentChatEvent> {
    for (;;) {
      const next = this.items.shift();
      if (next) yield next;
      else if (this.ended) return;
      else
        await new Promise<void>((resolve) => {
          this.wake = resolve;
        });
    }
  }
}

const HELP = {
  name: "search_help",
  description:
    "Mantua's own help topics: how the site works, trading, paper trading, funding, fees, safety and limits. Use it for any question about Mantua itself.",
};
const WEATHER = {
  name: "get_stadium_weather",
  description:
    "The National Weather Service forecast at an NFL team's home stadium from noon to 8 pm local time on one day, up to about six days ahead. Does not say whether a game is played.",
};

function toolsFor(deps: HomeChatDeps, now: () => number, events: Events): NeutralTool[] {
  const execute = deps.executeTool ?? executeResearchTool;
  const weather = deps.weather ?? stadiumWeather;
  const tool = (
    spec: { name: string; description: string; inputSchema?: Record<string, unknown> },
    input: z.ZodType,
    read: (input: Record<string, unknown>) => Promise<unknown>,
  ): NeutralTool => ({
    ...spec,
    kind: "read",
    input,
    external: true,
    ...(sourcesOfTool(spec.name)?.length === 0 ? { ownRecords: true as const } : {}),
    run: async (raw, { resultId, signal }) => {
      const args = raw as Record<string, unknown>;
      const at = { id: resultId, tool: spec.name };
      events.push({ type: "tool_start", ...at, args });
      try {
        const data = await read(args);
        // Past its time the model was told it failed: the page is told the same.
        if (signal.aborted) throw new Error("past its time");
        const shown: ToolResultEvent = {
          type: "tool_result",
          ...at,
          ok: true,
          data,
          ...(spec.name === HELP.name ? {} : { display: "card" as const }),
        };
        events.push(shown);
        return data;
      } catch (err) {
        logger.warn({ err, tool: spec.name }, "home chat: a read failed");
        events.push({ type: "tool_result", ...at, ok: false, error: READ_FAILED });
        throw new Error(READ_FAILED, { cause: err });
      }
    },
  });
  return [
    ...RESEARCH_TOOLS.map((t) =>
      tool(
        {
          name: t.name,
          description: t.description ?? "",
          inputSchema: t.input_schema,
        },
        // Each read checks its own input, as in the existing chat.
        z.record(z.string(), z.unknown()),
        (input) => execute(t.name, input),
      ),
    ),
    tool(HELP, z.object({ query: z.string().min(1).max(200) }).strict(), (i) =>
      Promise.resolve({ topics: searchKnowledge(String(i["query"])) }),
    ),
    tool(WEATHER, z.object({ team: z.string().min(2).max(40), date: z.iso.date() }).strict(), (i) =>
      weather(String(i["team"]), String(i["date"]), now()),
    ),
  ];
}

const DAY_MS = 86_400_000;
/** The days a read was asked for, when they are this week's or last week's: "last night" is a date the reader did not write. */
const daysAsked = (input: unknown, now: number): string[] =>
  Object.values(input !== null && typeof input === "object" ? input : {}).filter(
    (v): v is string =>
      typeof v === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      Math.abs(Date.parse(v) - now) <= 8 * DAY_MS,
  );

/** Names Mantua itself uses, which no result has to hold. */
const OWN_WORDS = [
  ...KNOWN_TEAM_NAMES,
  "Sports Agent",
  "National Weather Service",
  "US National Weather Service",
  "Prediction Market",
  "NFL",
  "NBA",
  "WNBA",
  "MLB",
  "NHL",
  "MLS",
];

/** One question, streamed. The same events as `runResearchChat`. */
export async function* runHomeChat(
  params: { message: string; history?: ResearchHistoryTurn[] },
  deps: HomeChatDeps = {},
): AsyncGenerator<AgentChatEvent> {
  const now = deps.now ?? Date.now;
  const events = new Events();
  const client: StoppableClient = deps.client ?? {
    create: (p, options) => getAnthropic().messages.create(p, options),
  };
  const usage =
    deps.usage ??
    databaseUsageRecorder(liveDb, {
      surface: "home_chat",
      now: Date.now,
      log: (line) => {
        logger.error(line, "home chat: a model usage record was not stored");
      },
    });
  const history = params.history ?? [];
  const typed = [...history.filter((h) => h.role === "user").map((h) => h.text), params.message];

  const left = new AbortController();
  /** Something was not given to the model, so a failing answer is not quoted back to it. */
  let partly = false;
  let hints: string[] = [];

  const run = async (): Promise<void> => {
    const turn = await runTurn({
      // Built here: this public route must not reach the operator's loop or its tools.
      model: createGatedModel({ primary: assistantProvider(client), usage }),
      tools: toolsFor(deps, now, events),
      system: HOME_SYSTEM,
      context: homeClock(new Date(now())),
      message: params.message,
      history: history.map((h) => ({
        role: h.role,
        content: h.role === "user" ? h.text : WITHHELD_TEXT,
      })),
      maxRounds: MAX_ROUNDS,
      maxToolCalls: MAX_TOOL_CALLS,
      maxOutputTokens: 4_000,
      toolTimeoutMs: TOOL_TIMEOUT_MS,
      turnTimeoutMs: TURN_TIMEOUT_MS,
      signal: left.signal,
      sameToolsOnRewrite: true,
      ownFields: () => undefined,
      // The problems quote the model's own words; with anything withheld they are counted, not quoted.
      rewriteRequest: (problems, withheld) =>
        `[Mantua check] Your answer was not shown: ${
          withheld.length === 0 && !partly
            ? problems.join("; ")
            : hints.join("; ") || "it could not be checked"
        }. Write it again without them, in two to four plain sentences: what the cards show and how to read them. Do not mention this check.`,
      checkAnswer: (text, trace) => {
        partly = trace.some((t) => t.given !== undefined);
        const read = trace.filter((t) => t.given === undefined && !t.error).map((t) => t.output);
        const faithfulness = checkFaithfulness(text, [
          ...read,
          {
            typed,
            own: OWN_WORDS,
            // What the model wrote into a call is its own text, not evidence; only near days are taken.
            days: trace.flatMap((t) => daysAsked(t.input, now())),
            today: homeClock(new Date(now())),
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
    (deps.record ?? recordWithheld(liveDb))(withheldSummary(turn.viewed), now());
    /** A result the reader has on the page: help has no card. */
    const shown = turn.trace.some((t) => !t.error && t.tool !== HELP.name);
    const read = turn.trace.some((t) => !t.error);
    let text: string;
    switch (turn.end) {
      case "answered":
        text = turn.text;
        break;
      case "model_refused":
        text = DECLINED;
        break;
      case "not_checked":
      case "round_limit":
      case "cut_off":
      case "time_limit":
        text = shown ? CARDS_ONLY : read ? NO_CARDS : UNFINISHED_LOOKUP;
        break;
      default:
        logger.warn(
          { end: turn.end, attempts: turn.attempts },
          "home chat: a turn ended without an answer",
        );
        // An error, so a visitor's question is given back. What was read stays on the page.
        events.push({
          type: "error",
          message: shown
            ? STOPPED
            : "The analyst is temporarily unavailable. Please try again later.",
        });
        return;
    }
    events.push({ type: "text", delta: text });
    logger.info(
      { end: turn.end, mode: turn.mode, tools: turn.trace.length, usage: turn.usage },
      "home chat turn",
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
    // The reader left, or the stream is over: nothing more is started.
    left.abort();
    waitUntil(running);
  }
  await running;
  if (fault !== undefined) throw fault instanceof Error ? fault : new Error("home chat failed");
  yield { type: "done" };
}
