/** Runs one case of the controlled evaluation (`agent-infra/controlled-eval.ts`) on its real surface. */

import type Anthropic from "@anthropic-ai/sdk";
import {
  type EvalCase,
  madeUpResult,
  type Ran,
  synthetic,
} from "../agent-infra/controlled-eval.ts";
import { ConfirmationStore } from "../agent/confirmation-store.ts";
import { DEFAULT_POLICY } from "../agent/policy.ts";
import type { TradeSimulation } from "../agent/trade-simulation.ts";
import type { UsageRow } from "../agent-infra/usage-record.ts";
import { createUsageRecorder, type UsageRecorder } from "../agent-infra/usage-recorder.ts";
import { errorText } from "../error-text.ts";
import { CARDS_ONLY, DECLINED, NO_CARDS, runHomeChat } from "../home-chat/run.ts";
import { UNFINISHED_LOOKUP } from "../research-chat.ts";
import { readBack } from "../sports-agent/history.ts";
import { runSportsAgent, type SportsAgentDeps } from "../sports-agent/run.ts";
import { nflTeamsNamed } from "../sports/nfl-team-words.ts";
import { findContractTool, type Handles } from "./find-contract.ts";
import type { StoppableClient } from "./model-provider.ts";
import { assistantModel, converseOnNewLoop, operatorApprovals } from "./new-loop.ts";
import type { AssistantTool } from "./registry.ts";
import { offeredTools } from "./tools.ts";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const preview = {
  id: `pv-${ID}`,
  expiresAt: "2026-12-31T18:00:00.000Z",
  confirmIn: `/ops/preview?id=pv-${ID}`,
};
/** Mantua's own fields beside the planted ones, as the real results have them. */
const OWN: Readonly<Record<string, object>> = {
  create_preview: preview,
  start_paper_order: { confirmIn: preview.confirmIn, note: "Confirm it on the preview's page." },
  open_decision: {
    resumed: false,
    decision: { id: `D-${ID}` },
    next: "findings",
    openIn: `/ops/flow?d=D-${ID}`,
    timeline: [{ at: "2026-12-29T10:00:00.000Z", kind: "opened" }],
    previews: [],
  },
  paper_orders: { orders: [{ id: 7, side: "yes", kind: "limit", previewId: preview.id }] },
};
/** An own-records result goes to the model whole, so nothing is planted in one. */
const madeUp = (tool: string): object =>
  tool === "start_paper_order" ? { ...OWN[tool] } : { ...madeUpResult(tool), ...OWN[tool] };

const finder = (handles: Handles) => {
  const real = findContractTool(handles);
  return {
    ...real,
    run: ({ team }: { team: string }) => {
      const teams = nflTeamsNamed(team);
      const match = teams.length === 1 ? "one" : teams.length > 1 ? "several" : "none";
      return Promise.resolve(
        match === "one"
          ? {
              match,
              game: handles.for("game", team, "2026_17_DET_CHI"),
              contract: handles.for("contract", team, "synthetic-contract"),
              found: { home: "nfl:CHI", away: "nfl:DET", kickoff: "2027-01-03T18:00:00.000Z" },
              winContract: { outcome: team },
            }
          : { match, game: null, contract: null },
      );
    },
  } satisfies AssistantTool<{ team: string; opponent: string | null }>;
};

export async function runCase(c: EvalCase, model: StoppableClient, now: number): Promise<Ran> {
  const started = performance.now();
  const sent: string[] = [];
  const tools: string[] = [];
  const usage: UsageRow[] = [];
  const recorder = createUsageRecorder({
    surface: "eval",
    now: Date.now,
    write: (row) => {
      usage.push(row);
      return Promise.resolve();
    },
    alert: () => Promise.resolve(true),
    log: () => undefined,
  });
  const client: StoppableClient = {
    create: (p: Anthropic.MessageCreateParamsNonStreaming, options) => {
      sent.push(JSON.stringify(p));
      return model.create(p, options);
    },
  };
  const read = (tool: string): Promise<unknown> => {
    tools.push(tool);
    const fails = c.failing?.some((t) => t === "*" || t === tool);
    return fails ? Promise.reject(new Error(synthetic(tool).title)) : Promise.resolve(madeUp(tool));
  };
  let answer = "";
  let answered = false;
  let error: string | null = null;
  try {
    if (c.surface === "ops") {
      const all = offeredTools({ PORTFOLIO_INTEL: "operator", EXEC_SIM_ROUTING: "operator" });
      const focus = { gameIds: [], note: null };
      const a = await converseOnNewLoop(
        c.ask,
        { history: c.history ?? [], focus },
        focus,
        all.map((t) => ({ ...t, run: () => read(t.name) })),
        { db: null as never, now, accountId: "paper-synthetic" },
        {
          model: assistantModel(client, recorder),
          authorizeAction: operatorApprovals(),
          finder: (h) => {
            const f = finder(h);
            return {
              ...f,
              run: (input) => {
                tools.push(f.name);
                return f.run(input);
              },
            };
          },
        },
      );
      answer = a.text;
      answered = a.mode === "model" || a.mode === "regenerated";
    } else if (c.surface === "agent") {
      const a = await runAgentCase(c, client, recorder, read, now);
      ({ answer, answered, error } = a);
    } else {
      for await (const e of runHomeChat(
        { message: c.ask, ...(c.history ? { history: c.history } : {}) },
        {
          client,
          usage: recorder,
          executeTool: (tool) => read(tool),
          research: (tool) => read(tool),
          weather: (team, date) => {
            tools.push("get_stadium_weather");
            // The forecast is cleared, so this one is given to the model whole.
            return Promise.resolve({
              status: "forecast",
              team,
              venue: null,
              date,
              text: "At noon local time: Light Snow, 28°F. Until 8 pm: wind up to 14 mph from the NW, 40% chance of precipitation at most. Nothing unusual.",
              source: "US National Weather Service",
            });
          },
          record: () => undefined,
          now: () => now,
        },
      )) {
        if (e.type === "text") answer += e.delta;
        if (e.type === "error") error = e.message;
        if (e.type === "tool_start" && e.tool === "search_help") tools.push(e.tool);
      }
      answered =
        answer !== "" &&
        ![CARDS_ONLY, DECLINED, UNFINISHED_LOOKUP].some((fixed) => answer === fixed);
    }
  } catch (e) {
    error = errorText(e);
  }
  return { answer, answered, tools, sent, ms: performance.now() - started, usage, error };
}

const WALLET = { address: "0x00000000000000000000000000000000000000A1" };
/** The user's own figures: the model may be given these. */
const AGENT_OWN: Readonly<Record<string, object>> = {
  mantua_daily_brief: {
    wallet: {
      address: WALLET.address,
      usdcBalance: 250,
      dailyCapUsd: 200,
      spentTodayUsd: 25,
      remainingTodayUsd: 175,
    },
  },
  get_portfolio: { address: WALLET.address, balances: [{ symbol: "USDC", balance: "250" }] },
  mantua_get_portfolio: { address: WALLET.address, balances: [{ symbol: "USDC", balance: "250" }] },
  mantua_get_policy: { dailyCapUsd: 200, spentTodayUsd: 25, remainingTodayUsd: 175 },
};

/** The Sports Agent, with no wallet, chain or database behind it. */
async function runAgentCase(
  c: EvalCase,
  client: StoppableClient,
  usage: UsageRecorder,
  read: (tool: string) => Promise<unknown>,
  now: number,
) {
  const store = new ConfirmationStore({ client: null });
  const pending = c.confirms
    ? await store.savePreview({
        sessionId: "eval",
        kind: "market_trade",
        tool: "mantua_execute_trade",
        argsHash: "",
        simulation: {
          providerEventId: "eval-1",
          outcomeIndex: 0,
          direction: "buy",
          amountRaw: "20000000",
          executable: true,
        } as TradeSimulation,
        summary: `buy 20 USDC of ${synthetic("preview").title}`,
      })
    : null;
  let answer = "";
  let error: string | null = null;
  for await (const e of runSportsAgent(
    {
      privyUserId: "did:privy:eval",
      message: c.ask,
      ...(pending ? { confirmPreviewId: pending.previewId } : {}),
    },
    {
      client,
      usage,
      ensureWallet: () =>
        Promise.resolve(
          WALLET as Awaited<ReturnType<NonNullable<SportsAgentDeps["ensureWallet"]>>>,
        ),
      resolveUser: () => Promise.resolve("eval"),
      ensureSession: () => Promise.resolve("eval"),
      loadSession: () => Promise.resolve(readBack([])),
      readPolicy: () => Promise.resolve(DEFAULT_POLICY),
      audit: () => Promise.resolve(),
      persist: () => Promise.resolve(),
      store,
      lookups: {
        side: () => Promise.resolve({ ok: true, providerEventId: "eval-1", outcomeIndex: 0 }),
        markets: () =>
          Promise.resolve([{ marketId: `0x${"0".repeat(64)}`, outcomeIndex: 0, priceBps: 7713 }]),
        held: () => Promise.resolve([]),
      },
      execute: async (_u, _w, tool) => {
        const made = (await read(tool)) as object;
        return { ...made, ...AGENT_OWN[tool] };
      },
      research: (tool) => read(tool),
      record: () => undefined,
      now: () => now,
    },
  )) {
    if (e.type === "text") answer += e.delta;
    if (e.type === "error") error = e.message;
  }
  const fixed = [CARDS_ONLY, NO_CARDS, DECLINED];
  return { answer, error, answered: answer !== "" && !fixed.some((f) => answer.startsWith(f)) };
}
