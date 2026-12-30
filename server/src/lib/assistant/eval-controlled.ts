/** Runs one case of the controlled evaluation (`agent-infra/controlled-eval.ts`) on its real surface. */

import type Anthropic from "@anthropic-ai/sdk";
import {
  type EvalCase,
  madeUpResult,
  PLANTED_GAME,
  PLANTED_MARKET,
  PLANTED_PRICE_BPS,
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
import type { MarketPositionRow } from "../sports/market-positions.ts";
import { KNOWN_TEAM_NAMES, nflTeamsNamed } from "../sports/nfl-team-words.ts";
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
/** The made-up game is told of the team asked about, as a real read would. */
function about(made: object, team: string | null): object {
  const code = team === null ? undefined : nflTeamsNamed(team).at(0);
  const name = KNOWN_TEAM_NAMES.find((n) => n.includes(" ") && nflTeamsNamed(n).at(0) === code);
  if (code === undefined || name === undefined || code === "CHI") return made;
  const from = JSON.stringify(made);
  const swapped = name === "Detroit Lions" ? "Chicago Bears" : "Detroit Lions";
  return JSON.parse(
    from
      .replaceAll("Detroit Lions", "@@")
      .replaceAll("Chicago Bears", name)
      .replaceAll("@@", swapped),
  ) as object;
}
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
              found: { kickoff: "Sunday, January 3, 2027 at 1:00 PM ET" },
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
  let team: string | null = null;
  const read = (tool: string, input?: unknown): Promise<unknown> => {
    tools.push(tool);
    const named = (input as { team?: unknown } | undefined)?.team;
    if (typeof named === "string") team = named;
    const fails = c.failing?.some((t) => t === "*" || t === tool);
    return fails
      ? Promise.reject(new Error(synthetic(tool).title))
      : Promise.resolve(about(madeUp(tool), team));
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
        all.map((t) => ({ ...t, run: (input: unknown) => read(t.name, input) })),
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
                team = input.team;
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
          executeTool: (tool, input) => read(tool, input),
          research: (tool, input) => read(tool, input),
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

const HELD: MarketPositionRow = {
  marketId: PLANTED_MARKET,
  outcomeIndex: 0,
  label: "Chicago Bears to beat Detroit Lions",
  state: "OPEN",
  startsAt: 1_798_999_200_000,
  side: "yes",
  balance: "12500000",
  impliedProbBps: PLANTED_PRICE_BPS,
  valueRaw: "7671250",
  league: "nfl",
  providerEventId: PLANTED_GAME,
  entryPriceBps: null,
  pnlRaw: null,
  potentialPayoutRaw: "12500000",
};

/** The Sports Agent, with no wallet, chain or database behind it. */
async function runAgentCase(
  c: EvalCase,
  client: StoppableClient,
  usage: UsageRecorder,
  read: (tool: string, input?: unknown) => Promise<unknown>,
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
          providerEventId: PLANTED_GAME,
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
      names: () => Promise.resolve([]),
      loadSession: () =>
        Promise.resolve(
          readBack(
            (c.history ?? []).map(({ role, text }) => ({
              role,
              content: text,
              parsedIntent: role === "user" ? null : { loop: "shared", given: [], steps: [] },
            })),
          ),
        ),
      readPolicy: () => Promise.resolve(DEFAULT_POLICY),
      audit: () => Promise.resolve(),
      persist: () => Promise.resolve(),
      store,
      lookups: {
        side: (team) =>
          Promise.resolve(
            nflTeamsNamed(team).length === 1
              ? { ok: true, providerEventId: PLANTED_GAME, outcomeIndex: 0 }
              : { ok: false, reason: `No game found for "${team}".` },
          ),
        teams: () => Promise.resolve(["Chicago Bears", "Detroit Lions"]),
        markets: () =>
          Promise.resolve([
            { marketId: PLANTED_MARKET, outcomeIndex: 0, priceBps: PLANTED_PRICE_BPS },
          ]),
        held: () => Promise.resolve(c.holds ? [HELD] : []),
      },
      execute: async (_u, _w, tool) => {
        const made = (await read(tool)) as object;
        // The user's own record as it is: planted values are not in one.
        return AGENT_OWN[tool] ?? made;
      },
      research: (tool, input) => read(tool, input),
      leagueRead: (tool, input) => read(tool, input),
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
