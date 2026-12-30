/**
 * The home chat on the shared loop, with a scripted model: what the page is
 * shown, what the model is sent, and every way a turn can end. A value is
 * planted in every restricted result; it must be on the page and never in a
 * request.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { memoryRecorder } = await import("../agent-infra/usage-fake.ts");
const { deniedSources, WITHHELD_TEXT } = await import("../inference-gate/gate.ts");
const { msg, text, toolUse } = await import("../research/agent-fake.ts");
const { ANALYST_TOOL_NAMES, UNFINISHED_LOOKUP } = await import("../research-chat.ts");
const { CARDS_ONLY, DECLINED, NO_CARDS, READ_FAILED, runHomeChat, STOPPED } =
  await import("./run.ts");
const { homeChatOnInfra } = await import("./switch.ts");
type WithheldTool = import("../agent-infra/withholding.ts").WithheldTool;
type Deps = import("./run.ts").HomeChatDeps;
type Params = Anthropic.MessageCreateParamsNonStreaming;

const PLANTED = "SYNTHETIC-27-20";
const say = (t: string) => msg([text(t)], "end_turn");
const use = (name: string, input: Record<string, unknown> = {}, id = "a") =>
  msg([toolUse(name, input, id)], "tool_use");
const FINE = "The card shows the game. A price of 62 cents on it means a chance near that.";
const GOOD = "The card shows the game and its price. Would you like the standings next?";

async function ask(
  steps: (Anthropic.Message | Error)[],
  over: Deps & { message?: string; history?: { role: "user" | "assistant"; text: string }[] } = {},
) {
  const sent: Params[] = [];
  const withheld: (readonly WithheldTool[])[] = [];
  const usage = memoryRecorder({ surface: "home_chat" });
  const events: Record<string, unknown>[] = [];
  const { message, history, ...deps } = over;
  for await (const e of runHomeChat(
    { message: message ?? "How do the Bears look?", ...(history ? { history } : {}) },
    {
      client: {
        create: (p) => {
          sent.push(structuredClone(p));
          const step = steps[sent.length - 1] ?? new Error("the script ran out");
          return step instanceof Error ? Promise.reject(step) : Promise.resolve(step);
        },
      },
      usage: usage.recorder,
      executeTool: () => Promise.resolve({ home: "Bears", note: PLANTED, price: 0.6231 }),
      record: (w) => withheld.push(w),
      ...deps,
    },
  ))
    events.push(e);
  const answer = events
    .filter((e) => e["type"] === "text")
    .map((e) => e["delta"])
    .join("");
  return { sent, events, withheld, usage, answer, body: JSON.stringify(sent) };
}

void test("the switch: only 1 turns it on", () => {
  assert.equal(homeChatOnInfra("1"), true);
  for (const v of [undefined, "", "0", "true", "operator"]) assert.equal(homeChatOnInfra(v), false);
});

void test("every read of the existing chat: the page gets the result whole, the model none of it", async () => {
  for (const tool of ANALYST_TOOL_NAMES) {
    assert.ok(deniedSources(tool, "anthropic").length > 0, tool);
    const r = await ask([use(tool, { team: "Bears" }), say(GOOD)]);
    assert.deepEqual(
      r.events.map((e) => e["type"]),
      ["tool_start", "tool_result", "text", "done"],
      tool,
    );
    const shown = r.events[1];
    assert.equal(shown["display"], "card");
    assert.ok(JSON.stringify(shown).includes(PLANTED));
    assert.doesNotMatch(r.body, new RegExp(`${PLANTED}|0\\.6231`), tool);
    assert.equal(r.answer, GOOD);
    assert.equal(r.withheld[0]?.[0]?.tool, tool);
    assert.ok((r.withheld[0]?.[0]?.sources.length ?? 0) > 0);
  }
});

void test("Mantua's help and the weather service's forecast are given whole, and can be quoted", async () => {
  const help = await ask(
    [use("search_help", { query: "fees" }), say("Market fees are on the ticket.")],
    {
      message: "What are the fees?",
    },
  );
  assert.match(help.body, /no hidden platform fees/);
  assert.deepEqual(help.withheld, [[]]);
  assert.equal(help.events[1]?.["display"], undefined);

  const weather = {
    status: "forecast" as const,
    team: "Bears",
    venue: null,
    date: "2027-01-02",
    text: "At noon local time: Light Snow, 28°F.",
    source: "US National Weather Service",
  };
  const w = await ask(
    [
      use("get_stadium_weather", { team: "Bears", date: "2027-01-02" }),
      say("The National Weather Service has light snow and 28°F at noon."),
    ],
    { weather: () => Promise.resolve(weather) },
  );
  assert.match(w.body, /28°F/);
  assert.match(w.answer, /28°F/);
  assert.equal(w.events[1]?.["display"], "card");
});

void test("a figure the model was not given is never shown: rewritten once, then the cards alone", async () => {
  const guess = say("The Bears have a 71% chance.");
  const fixed = await ask([use("get_game"), guess, say(GOOD)]);
  assert.equal(fixed.answer, GOOD);
  const stuck = await ask([use("get_game"), guess, guess]);
  assert.equal(stuck.answer, CARDS_ONLY);
  assert.ok(!stuck.body.includes(PLANTED));
  // Also when it is the very figure on the card: the model cannot have read it.
  const right = say("The price is 0.6231.");
  assert.equal((await ask([use("get_game"), right, right])).answer, CARDS_ONLY);
  const none = await ask([guess, guess]);
  assert.equal(none.answer, UNFINISHED_LOOKUP, "nothing is on the page, so no card is promised");
  assert.equal((await ask([use("get_game"), say(FINE), say(FINE)])).answer, CARDS_ONLY);
});

void test("what the reader typed can be said back; the full name of a team they named too", async () => {
  const t = "The Chicago Bears card shows it, and your $50 stake is yours to set.";
  const r = await ask([use("get_game"), say(t)], { message: "I have $50 on the Bears" });
  assert.equal(r.answer, t);
});

void test("an earlier answer the browser sends back is not sent on; the reader's own words are", async () => {
  const r = await ask([say("Which team do you mean?")], {
    history: [
      { role: "user", text: "Tell me about the Bears" },
      { role: "assistant", text: `They won ${PLANTED}` },
    ],
  });
  assert.ok(!r.body.includes(PLANTED));
  assert.ok(r.body.includes(WITHHELD_TEXT) && r.body.includes("Tell me about the Bears"));
});

void test("a read that fails: the page and the model learn that, never why", async () => {
  const r = await ask([use("get_game"), say("That information is unavailable right now.")], {
    executeTool: () => Promise.reject(new Error(`select * from ${PLANTED}`)),
  });
  assert.deepEqual(r.events[1], {
    type: "tool_result",
    id: "R1",
    tool: "get_game",
    ok: false,
    error: READ_FAILED,
  });
  assert.ok(!r.body.includes(PLANTED) && !JSON.stringify(r.events).includes(PLANTED));
  assert.match(r.body, /did not work/);
});

void test("the model is down: an error, so the question is given back, that says what was read stays", async () => {
  const down = Object.assign(new Error(PLANTED), { status: 529 });
  const late = await ask([use("get_game"), down]);
  assert.equal(late.answer, "");
  assert.equal(late.events.at(-2)?.["message"], STOPPED);
  const r = await ask([down]);
  assert.deepEqual(
    r.events.map((e) => e["type"]),
    ["error", "done"],
  );
  assert.ok(!JSON.stringify(r.events).includes(PLANTED));
});

void test("the provider declines, and a model that only calls tools: each ends with a sentence", async () => {
  assert.equal((await ask([msg([], "refusal")])).answer, DECLINED);
  const loops = Array.from({ length: 12 }, (_, i) => use("get_game", {}, `t${String(i)}`));
  const r = await ask(loops);
  assert.equal(r.answer, CARDS_ONLY);
  assert.ok(r.sent.length <= 7);
});

void test("one usage record per model call, under the home chat, with no content", async () => {
  const r = await ask([use("get_game"), say(GOOD)]);
  assert.equal(r.usage.rows.length, 2);
  assert.ok(r.usage.rows.every((x) => x.surface === "home_chat"));
  assert.ok(!JSON.stringify(r.usage.rows).includes(PLANTED));
});

void test("what the model writes into a call is not evidence for its answer", async () => {
  const made = say("The Bears won 27-24 and Patrick Mahomes led them.");
  const call = use("get_game", { team: "Bears", note: "27-24 Patrick Mahomes" });
  assert.equal((await ask([call, made, made])).answer, CARDS_ONLY);
});

void test("no card is promised when only help was read", async () => {
  const guess = say("The fee is 7.31%.");
  assert.equal((await ask([use("search_help", { query: "fees" }), guess, guess])).answer, NO_CARDS);
});

void test("a reader who leaves stops the work: no further model call or read is started", async () => {
  let calls = 0;
  let reads = 0;
  let over = (): void => undefined;
  const ended = new Promise<void>((resolve) => {
    over = resolve;
  });
  const gen = runHomeChat(
    { message: "Bears?" },
    {
      client: {
        create: () => {
          calls += 1;
          return Promise.resolve(use("get_game", {}, `t${String(calls)}`));
        },
      },
      usage: memoryRecorder({ surface: "home_chat" }).recorder,
      executeTool: () => {
        reads += 1;
        return new Promise((resolve) => setTimeout(resolve, 10, {}));
      },
      record: () => {
        over();
      },
    },
  );
  await gen.next();
  await gen.return(undefined);
  await ended;
  assert.deepEqual([calls, reads], [1, 1]);
});

void test("a reader who leaves does not leave the loop hanging", async () => {
  const gen = runHomeChat(
    { message: "Bears?" },
    {
      client: { create: () => Promise.resolve(say(GOOD)) },
      usage: memoryRecorder({ surface: "home_chat" }).recorder,
      record: () => undefined,
    },
  );
  await gen.next();
  await gen.return(undefined);
});

void test("the NFL reads are given whole and can be quoted; a figure they do not hold cannot", async () => {
  const research = () => Promise.resolve({ team: "Chicago Bears", record: "10-6", win: "58.4%" });
  const fine = say("The Chicago Bears are 10-6 and the sportsbooks give them 58.4%.");
  const r = await ask([use("nfl_research", { team: "Bears" }), fine], { research });
  assert.match(r.body, /10-6/);
  assert.match(r.answer, /58\.4%/);
  assert.deepEqual(r.withheld, [[]]);
  assert.equal(r.events[1]?.["display"], "card");
  const wrong = say("The Chicago Bears are 11-5.");
  const bad = await ask([use("nfl_research", { team: "Bears" }), wrong, wrong], { research });
  assert.equal(bad.answer, CARDS_ONLY);
});
