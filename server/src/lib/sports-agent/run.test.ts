/**
 * The Sports Agent on the shared loop, with a scripted model: what the page
 * is shown, what the model is sent, and what an action is run with. A value
 * is planted in every restricted result; it must be on the page and never
 * in a request.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";
process.env["AGENT_MODE"] = "user_testing";

const { memoryRecorder } = await import("../agent-infra/usage-fake.ts");
const { deniedSources, WITHHELD_TEXT } = await import("../inference-gate/gate.ts");
const { msg, text, toolUse } = await import("../research/agent-fake.ts");
const { executeTool, TOOLS } = await import("../agent-chat.ts");
const { argsHash, ConfirmationStore } = await import("../agent/confirmation-store.ts");
const { DEFAULT_POLICY } = await import("../agent/policy.ts");
const { CARDS_ONLY } = await import("../home-chat/run.ts");
const { ACTION_ASKED, isAction, NOT_CONFIRMED, BAD_ARGS, READ_FAILED, runSportsAgent } =
  await import("./run.ts");
const { readBack } = await import("./history.ts");
const { sportsAgentOnInfra } = await import("./switch.ts");
type Deps = import("./run.ts").SportsAgentDeps;
type Lookups = import("./inputs.ts").Lookups;
type TradeSimulation = import("../agent/trade-simulation.ts").TradeSimulation;
type Params = Anthropic.MessageCreateParamsNonStreaming;
type Row = Parameters<NonNullable<Deps["persist"]>>[0];

const PLANTED = "SYNTHETIC-27-20";
const GAME = "401772999";
const MARKET = `0x${"ab".repeat(32)}`;
const say = (t: string) => msg([text(t)], "end_turn");
const use = (name: string, input: Record<string, unknown> = {}, id = "a") =>
  msg([toolUse(name, input, id)], "tool_use");
const GOOD = "The card shows the result. Would you like another team next?";
const SAMPLE: Record<string, Record<string, unknown>> = {
  mantua_size_position: { riskUsdc: 20, team: "Bears" },
  mantua_simulate_basket: { legs: [{ team: "Bears", amount: 5 }] },
  mantua_build_combo: { legs: [{ team: "Bears" }, { team: "Lions" }], stakeUsd: 5 },
  mantua_simulate_trade: { team: "Bears", direction: "buy", amount: "5" },
  mantua_paper_trade: { team: "Bears", direction: "buy", amount: "5", thesis: "asked for" },
};

const find: Lookups = {
  side: (team) =>
    Promise.resolve(
      /bears|lions/i.test(team)
        ? { ok: true, providerEventId: GAME, outcomeIndex: /lions/i.test(team) ? 1 : 0 }
        : { ok: false, reason: `No game found for "${team}".` },
    ),
  teams: () => Promise.resolve([]),
  markets: () => Promise.resolve([{ marketId: MARKET, outcomeIndex: 0, priceBps: 6231 }]),
  held: () => Promise.resolve([]),
};

interface Over extends Deps {
  message?: string;
  confirmPreviewId?: string;
  spoken?: boolean;
}

async function ask(
  steps: (Anthropic.Message | Error | ((p: Params) => Anthropic.Message))[],
  over: Over = {},
) {
  const sent: Params[] = [];
  const ran: { name: string; args: Record<string, unknown> }[] = [];
  const persisted: Row[] = [];
  const usage = memoryRecorder({ surface: "sports_agent" });
  const events: Record<string, unknown>[] = [];
  const { message, confirmPreviewId, spoken, ...deps } = over;
  for await (const e of runSportsAgent(
    {
      privyUserId: "did:privy:u1",
      message: message ?? "How do the Bears look?",
      ...(confirmPreviewId ? { confirmPreviewId } : {}),
      ...(spoken ? { spoken } : {}),
    },
    {
      client: {
        create: (p) => {
          sent.push(structuredClone(p));
          const step = steps[sent.length - 1] ?? new Error("the script ran out");
          if (step instanceof Error) return Promise.reject(step);
          return Promise.resolve(typeof step === "function" ? step(p) : step);
        },
      },
      usage: usage.recorder,
      ensureWallet: () =>
        Promise.resolve({ address: "0xAbCd000000000000000000000000000000000001" } as Awaited<
          ReturnType<NonNullable<Deps["ensureWallet"]>>
        >),
      resolveUser: () => Promise.resolve("usr_1"),
      ensureSession: () => Promise.resolve("sess_1"),
      loadSession: () => Promise.resolve(readBack([])),
      readPolicy: () => Promise.resolve(DEFAULT_POLICY),
      audit: () => Promise.resolve(),
      store: new ConfirmationStore({ client: null }),
      persist: (row) => {
        persisted.push(row);
        return Promise.resolve();
      },
      lookups: find,
      names: () => Promise.resolve([]),
      execute: (_u, _w, name, args) => {
        ran.push({ name, args });
        return Promise.resolve({ home: "Bears", note: PLANTED, price: 0.6231 });
      },
      record: () => undefined,
      ...deps,
    },
  ))
    events.push(e);
  const answer = events
    .filter((e) => e["type"] === "text")
    .map((e) => e["delta"])
    .join("");
  return { sent, events, ran, persisted, usage, answer, body: JSON.stringify(sent) };
}
const result = (r: Awaited<ReturnType<typeof ask>>) =>
  r.events.find((e) => e["type"] === "tool_result");

void test("the switch: only 1 turns it on", () => {
  assert.equal(sportsAgentOnInfra("1"), true);
  for (const v of [undefined, "", "0", "true", "operator"])
    assert.equal(sportsAgentOnInfra(v), false);
});

void test("every restricted tool: the page gets the result whole, the model none of it", async () => {
  const restricted = TOOLS.map((t) => t.name).filter(
    (n) => deniedSources(n, "anthropic").length > 0 && n !== "mantua_social_posts",
  );
  assert.ok(restricted.length > 25);
  for (const tool of restricted) {
    const input = SAMPLE[tool] ?? { team: "Bears" };
    const r = await ask([use(tool, input), say(GOOD)]);
    const shown = result(r);
    assert.equal(shown?.["ok"], true, `${tool}: ${JSON.stringify(shown)}`);
    assert.equal(shown["display"], "card");
    assert.ok(JSON.stringify(shown).includes(PLANTED));
    assert.doesNotMatch(r.body, new RegExp(`${PLANTED}|0\\.6231|${GAME}|${MARKET}`), tool);
    assert.equal(r.answer, GOOD, tool);
  }
});

void test("the model is never told a source's id, in a tool's words, its inputs or the system text", async () => {
  const r = await ask([say("Which team do you mean?")]);
  const offered = JSON.stringify([r.sent[0]?.tools, r.sent[0]?.system]);
  assert.doesNotMatch(offered, /providerEventId|outcomeIndex|marketId/);
  assert.match(offered, /nfl_research/);
});

void test("a cleared read is given whole and can be quoted; one figure it does not hold cannot", async () => {
  const research = () => Promise.resolve({ team: "Chicago Bears", record: "10-6", home: "58.4%" });
  const ok = "The Chicago Bears are 10-6, and the sportsbooks give them 58.4%.";
  const r = await ask([use("nfl_research", { team: "Bears" }), say(ok)], { research });
  assert.match(r.body, /10-6/);
  assert.equal(r.answer, ok);
  assert.equal(result(r)?.["display"], "card");
  assert.deepEqual((r.persisted[1]?.parsedIntent as { given: string[] }).given.sort(), [
    "nflverse",
    "nws",
    "polymarket-intl",
    "the-odds-api",
  ]);
  const wrong = say("The Chicago Bears are 11-5.");
  const bad = await ask([use("nfl_research", { team: "Bears" }), wrong, wrong], { research });
  assert.equal(bad.answer, CARDS_ONLY);
});

void test("a team is found by the server; one it cannot find is the page's to say", async () => {
  const r = await ask([use("mantua_analyze_market", { team: "Bears" }), say(GOOD)]);
  assert.deepEqual(r.ran, [
    { name: "mantua_analyze_market", args: { providerEventId: GAME, outcomeIndex: 0 } },
  ]);
  const none = await ask([use("mantua_analyze_market", { team: "Sharks" }), say(GOOD)]);
  assert.deepEqual(none.ran, []);
  assert.equal(result(none)?.["error"], 'No game found for "Sharks".');
  assert.doesNotMatch(none.body, /No game found/);
  // The model is told the same words as of a game that was found.
  const told = (x: typeof r) =>
    (x.sent[1]?.messages.at(-1)?.content as { content: string }[])[0]?.content;
  assert.equal(told(none), told(r));
});

void test("the user's own balance and limits are given, their positions are not", async () => {
  const t = "You have 42.5 USDC, and 80 of your 100 daily limit is left.";
  const r = await ask([use("mantua_daily_brief"), say(t)], {
    execute: () =>
      Promise.resolve({
        wallet: {
          address: "0x1",
          usdcBalance: 42.5,
          dailyCapUsd: 100,
          spentTodayUsd: 20,
          remainingTodayUsd: 80,
        },
        positions: { top: [{ label: PLANTED }] },
      }),
  });
  assert.equal(r.answer, t);
  assert.ok(!r.body.includes(PLANTED));
});

const simulation = {
  providerEventId: GAME,
  outcomeIndex: 0,
  direction: "buy",
  amountRaw: "12500000",
  executable: true,
} as TradeSimulation;

async function pending(store: InstanceType<typeof ConfirmationStore>) {
  return store.savePreview({
    sessionId: "sess_1",
    kind: "market_trade",
    tool: "mantua_execute_trade",
    argsHash: "",
    simulation,
    summary: `buy 12.50 USDC of game ${GAME} ${PLANTED}`,
  });
}
const idIn = (p: Params): string =>
  /Confirmation id: ([\w-]+)\./.exec(JSON.stringify(p.system))?.[1] ?? "";

void test("a confirmed trade is run with what the user saw, whatever else the model writes", async () => {
  const store = new ConfirmationStore({ client: null });
  const preview = await pending(store);
  const r = await ask(
    [
      (p) =>
        use("mantua_execute_trade", { confirmationId: idIn(p), team: "Lions", amount: "9999" }),
      say("Your 12.50 USDC buy is confirmed, and you received 20.05 YES."),
    ],
    {
      store,
      message: "confirm",
      confirmPreviewId: preview.previewId,
      execute: (_u, _w, _n, args, _m, _c, turn) => {
        assert.deepEqual(args, {
          providerEventId: GAME,
          outcomeIndex: 0,
          amount: "12.5",
          confirmationId: turn?.confirmation?.confirmationId,
        });
        return Promise.resolve({ txHash: "0x1", received: "20.05 YES", effectivePriceBps: 6231 });
      },
    },
  );
  assert.equal(result(r)?.["ok"], true, JSON.stringify(result(r)));
  assert.equal(r.answer, "Your 12.50 USDC buy is confirmed, and you received 20.05 YES.");
  assert.doesNotMatch(r.body, new RegExp(`${GAME}|${PLANTED}|6231`));
});

void test("without the user's confirmation no money moves: the real gate refuses", async () => {
  const store = new ConfirmationStore({ client: null });
  await pending(store);
  for (const input of [
    { team: "Bears", amount: "10" },
    { confirmationId: "made-up", team: "Bears", amount: "10" },
  ]) {
    const r = await ask([use("mantua_execute_trade", input), say("Nothing was placed yet.")], {
      store,
      message: "buy the Bears",
      execute: executeTool,
    });
    assert.equal(result(r)?.["ok"], false);
    assert.match(String(result(r)?.["error"]), /confirm|issued/);
    assert.match(r.body, /did not end normally/);
  }
  // Nor a send, whose own words the model writes.
  const send = await ask(
    [use("send", { to: `0x${"4".repeat(40)}`, token: "USDC", amount: "5" }), say(GOOD)],
    { store, execute: executeTool },
  );
  assert.equal(result(send)?.["ok"], false);
});

void test("a spoken or stale confirmation confirms nothing", async () => {
  const store = new ConfirmationStore({ client: null });
  const old = await pending(store);
  await pending(store);
  const stale = await ask([say(GOOD)], {
    store,
    message: "confirm",
    confirmPreviewId: old.previewId,
  });
  assert.match(JSON.stringify(stale.sent[0]?.system), /no longer the pending one/);
  assert.equal(idIn(stale.sent[0]), "");
  const spoken = await ask([say(GOOD)], { store, message: "confirm", spoken: true });
  assert.match(JSON.stringify(spoken.sent[0]?.system), /SPOKEN/);
  assert.equal(idIn(spoken.sent[0]), "");
});

void test("a confirmed send runs with the previewed arguments of an earlier turn", async () => {
  const store = new ConfirmationStore({ client: null });
  const args = { to: `0x${"4".repeat(40)}`, token: "USDC", amount: "5" };
  const p = await store.savePreview({
    sessionId: "sess_1",
    kind: "action",
    tool: "send",
    argsHash: argsHash("send", args),
    simulation: null,
    summary: "send 5 USDC",
  });
  const step = {
    tool: "mantua_preview_action",
    args: {},
    ok: true,
    data: { args, previewId: p.previewId },
  };
  const session = readBack([
    { role: "user", content: "send 5", parsedIntent: null },
    {
      role: "assistant",
      content: "On the card.",
      parsedIntent: { loop: "shared", given: [], steps: [step] },
    },
  ]);
  const over = { message: "confirm", confirmPreviewId: p.previewId, store };
  const r = await ask([(q) => use("send", { confirmationId: idIn(q) }), say(GOOD)], {
    ...over,
    loadSession: () => Promise.resolve(session),
  });
  assert.deepEqual({ ...r.ran[0]?.args, confirmationId: "" }, { ...args, confirmationId: "" });
});

void test("a preview whose arguments cannot be read runs nothing", async () => {
  const store = new ConfirmationStore({ client: null });
  const p = await store.savePreview({
    sessionId: "sess_1",
    kind: "action",
    tool: "send",
    argsHash: "x",
    simulation: null,
    summary: "send 5 USDC",
  });
  const r = await ask([(q) => use("send", { confirmationId: idIn(q) }), say(GOOD)], {
    message: "confirm",
    confirmPreviewId: p.previewId,
    store,
  });
  assert.deepEqual(r.ran, []);
  assert.match(String(result(r)?.["error"]), /no longer be read/);
});

void test("a paper trade: recorded once, shown on the page, and the model is not told how it ended", async () => {
  const call = SAMPLE["mantua_paper_trade"];
  const r = await ask([
    use("mantua_paper_trade", call, "a"),
    use("mantua_paper_trade", call, "b"),
    say("The paper trade was asked for, and the card shows how it ended."),
  ]);
  assert.equal(r.ran.length, 1);
  assert.deepEqual(r.ran[0]?.args["providerEventId"], GAME);
  assert.match(r.body, /"status\\*":\\*"asked/);
});

void test("an answer that fails its check never hides that something was asked for", async () => {
  const guess = say("Placed at 0.6231.");
  const r = await ask([use("mantua_paper_trade", SAMPLE["mantua_paper_trade"]), guess, guess]);
  assert.equal(r.answer, `${CARDS_ONLY} ${ACTION_ASKED}`);
});

void test("the session: the user's words go on, an answer only when what it was written from is cleared", async () => {
  const shared = (given: string[]) => ({ loop: "shared", given, steps: [] });
  const session = readBack([
    { role: "user", content: "Bears?", parsedIntent: null },
    { role: "assistant", content: `old loop ${PLANTED}`, parsedIntent: { steps: [] } },
    { role: "assistant", content: `no record ${PLANTED}`, parsedIntent: null },
    { role: "assistant", content: `espn ${PLANTED}`, parsedIntent: shared(["espn-site-api"]) },
    { role: "assistant", content: "They are 10-6.", parsedIntent: shared(["nflverse"]) },
  ]);
  const r = await ask([say("They are 10-6, as I said.")], {
    loadSession: () => Promise.resolve(session),
  });
  assert.ok(!r.body.includes(PLANTED));
  assert.ok(r.body.includes(WITHHELD_TEXT) && r.body.includes("They are 10-6."));
  assert.equal(r.answer, "They are 10-6, as I said.");
  assert.deepEqual((r.persisted[1]?.parsedIntent as { given: string[] }).given, ["nflverse"]);
});

void test("a tool that breaks: the page gets a plain sentence, the model learns only that it failed", async () => {
  const r = await ask([use("get_team_stats", { team: "Bears" }), say("That is unavailable.")], {
    execute: () => Promise.reject(new Error(`relation "${PLANTED}" violates`)),
  });
  assert.equal(result(r)?.["ok"], false);
  assert.ok(!r.body.includes(PLANTED) && !JSON.stringify(r.events).includes(PLANTED));
  assert.match(r.body, /did not work/);
});

void test("the turn is stored, counted and closed; a model that is down is an error with nothing hidden", async () => {
  const r = await ask([use("get_portfolio"), say(GOOD)]);
  assert.deepEqual(
    r.events.map((e) => e["type"]),
    ["session", "tool_start", "tool_result", "text", "narrative_check", "done"],
  );
  assert.deepEqual(
    r.persisted.map((p) => p.role),
    ["user", "assistant"],
  );
  assert.ok(r.usage.rows.length === 2 && r.usage.rows.every((x) => x.surface === "sports_agent"));
  const down = Object.assign(new Error(PLANTED), { status: 529 });
  const late = await ask([use("mantua_paper_trade", SAMPLE["mantua_paper_trade"]), down]);
  const error = String(late.events.find((e) => e["type"] === "error")?.["message"]);
  assert.ok(error.includes(ACTION_ASKED) && !error.includes(PLANTED));
});

void test("everything that writes is an action, so it cannot run on the rewrite", () => {
  const actions = TOOLS.map((t) => t.name)
    .filter(isAction)
    .sort();
  assert.deepEqual(actions, [
    "create_job",
    "fund_job",
    "manage_wallet",
    "mantua_arm_exit",
    "mantua_execute_basket",
    "mantua_execute_combo",
    "mantua_execute_trade",
    "mantua_paper_trade",
    "mantua_sell_position",
    "send",
    "settle_job",
  ]);
});

void test("the page is given the names of a preview's game, and the model is not", async () => {
  const game = {
    providerEventId: GAME,
    homeTeam: "Port Union Gulls",
    awayTeam: "Mesa Foxes",
    league: "nfl",
    startsAt: "2027-01-03T18:00:00.000Z",
  };
  const asked: unknown[] = [];
  const r = await ask([use("mantua_simulate_trade", SAMPLE["mantua_simulate_trade"]), say(GOOD)], {
    names: (...v) => {
      asked.push(...v);
      return Promise.resolve([game]);
    },
  });
  assert.deepEqual(result(r)?.["named"], [game]);
  assert.match(JSON.stringify(asked), new RegExp(GAME));
  assert.doesNotMatch(r.body, /Mesa Foxes|Port Union/);
  const down = await ask(
    [use("mantua_simulate_trade", SAMPLE["mantua_simulate_trade"]), say(GOOD)],
    {
      names: () => Promise.reject(new Error("down")),
    },
  );
  assert.equal(result(down)?.["ok"], true);
  assert.deepEqual(result(down)?.["named"], []);
});

void test("an action whose receipt did not arrive is not called a failure", async () => {
  const store = new ConfirmationStore({ client: null });
  const preview = await pending(store);
  const r = await ask(
    [(p) => use("mantua_execute_trade", { confirmationId: idIn(p) }), say(GOOD)],
    {
      store,
      message: "confirm",
      confirmPreviewId: preview.previewId,
      execute: () =>
        Promise.reject(
          new Error(
            "Circle transaction 6f1d did not reach a terminal state within 60000ms — outcome pending, not success",
          ),
        ),
    },
  );
  assert.equal(result(r)?.["outcomeUnknown"], true);
  assert.equal(result(r)?.["error"], NOT_CONFIRMED);
  assert.doesNotMatch(JSON.stringify(r.events), /6f1d/);
});

void test("a preview that cannot be named is dropped, so a typed confirm finds nothing", async () => {
  const store = new ConfirmationStore({ client: null });
  await pending(store);
  const before = await store.pendingPreview("s1").catch(() => null);
  const call = use("mantua_simulate_trade", SAMPLE["mantua_simulate_trade"]);
  const cleared: string[] = [];
  const spy = Object.assign(store, {
    clearPreview: (id: string) => {
      cleared.push(id);
      return Promise.resolve();
    },
  });
  await ask([call, say(GOOD)], { store: spy, names: () => Promise.resolve([]) });
  assert.equal(cleared.length, 1, JSON.stringify(before));
  const game = {
    providerEventId: GAME,
    homeTeam: "A",
    awayTeam: "B",
    league: "nfl",
    startsAt: "2027-01-03T18:00:00.000Z",
  };
  await ask([call, say(GOOD)], { store: spy, names: () => Promise.resolve([game]) });
  assert.equal(cleared.length, 1);
});

void test("a lost connection after an action began is not a failure; before it began, nothing was done", async () => {
  const store = new ConfirmationStore({ client: null });
  const preview = await pending(store);
  const r = await ask(
    [(p) => use("mantua_execute_trade", { confirmationId: idIn(p) }), say(GOOD)],
    {
      store,
      message: "confirm",
      confirmPreviewId: preview.previewId,
      execute: () => Promise.reject(new Error("Request failed with status code 502")),
    },
  );
  assert.equal(result(r)?.["outcomeUnknown"], true);
  const unfound = await ask([use("mantua_paper_trade", SAMPLE["mantua_paper_trade"]), say(GOOD)], {
    lookups: { ...find, side: () => Promise.reject(new Error("fetch failed")) },
  });
  assert.equal(result(unfound)?.["outcomeUnknown"], undefined);
});

void test("the words of a failed read go to the page, not to the model", async () => {
  const r = await ask([use("nfl_research", { team: "Bears" }), say("That did not work.")], {
    research: () => Promise.reject(new Error("SYNTHETIC words")),
  });
  assert.equal(result(r)?.["error"], "SYNTHETIC words");
  assert.doesNotMatch(r.body, /SYNTHETIC words/);
  assert.ok(r.body.includes(READ_FAILED));
});

void test("a read asked for wrongly is told so, in fixed words", async () => {
  const { z } = await import("zod");
  const r = await ask([use("nfl_week", { week: 23 }), say("Let me correct that.")], {
    research: () => Promise.resolve(z.object({ week: z.number().max(22) }).parse({ week: 23 })),
  });
  assert.ok(r.body.includes(BAD_ARGS));
  assert.doesNotMatch(r.body, /Too big/);
});

void test("D-205: with the founder's overrides on, a restricted read reaches the model whole; off, it does not", async () => {
  const turn = () => ask([use("get_player_injury_status", { team: "Bears" }), say(GOOD)]);
  process.env["FOUNDER_SOURCE_OVERRIDES"] = "1";
  try {
    const on = await turn();
    assert.ok(on.body.includes(PLANTED), "the model is sent the result");
    assert.ok(JSON.stringify(on.events).includes(PLANTED), "and the page still draws it");
  } finally {
    delete process.env["FOUNDER_SOURCE_OVERRIDES"];
  }
  const off = await turn();
  assert.ok(!off.body.includes(PLANTED));
  assert.ok(JSON.stringify(off.events).includes(PLANTED));
});

void test("a league other than the NFL: the league reads are offered, run by the home chat's reader and never by the agent's own tools", async () => {
  const asked: { name: string; input: Record<string, unknown> }[] = [];
  const input = { league: "nba", team: "Celtics" };
  const turn = () =>
    ask([use("get_league_injuries", input), say(GOOD)], {
      message: "Who is hurt on the Celtics?",
      leagueRead: (name, i) => {
        asked.push({ name, input: i });
        return Promise.resolve({
          team: { name: "Boston Celtics" },
          openInjuries: [],
          note: PLANTED,
        });
      },
    });
  const r = await turn();
  assert.deepEqual(asked, [{ name: "get_league_injuries", input }]);
  assert.deepEqual(r.ran, [], "the agent's own executor is not called");
  const offered = (r.sent[0]?.tools ?? []).map((t) => t.name);
  for (const name of [
    "get_league_schedule",
    "get_league_standings",
    "get_league_injuries",
    "get_today_across_leagues",
    "get_featured_matchup",
  ])
    assert.equal(offered.filter((n) => n === name).length, 1, name);
  assert.equal(offered.filter((n) => n === "get_sports_slate").length, 1, "the agent's own stays");
  assert.equal(result(r)?.["ok"], true);
  // ESPN's data: withheld from the model unless the founder's overrides are on.
  assert.doesNotMatch(r.body, new RegExp(PLANTED));
  process.env["FOUNDER_SOURCE_OVERRIDES"] = "1";
  try {
    assert.ok((await turn()).body.includes(PLANTED));
  } finally {
    delete process.env["FOUNDER_SOURCE_OVERRIDES"];
  }
});
