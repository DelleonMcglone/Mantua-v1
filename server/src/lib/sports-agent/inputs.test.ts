/** From a team's name to what a tool is run with. */
import assert from "node:assert/strict";
import { test } from "node:test";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { TOOLS } = await import("../agent-chat.ts");
const { modelView } = await import("../inference-gate/model-view.ts");
const { NotResolved, specOf, toolArgs } = await import("./inputs.ts");
const { sideFinder } = await import("./lookups.ts");
const { ownFieldsOf, SPORTS_AGENT_VIEWS } = await import("./own-fields.ts");
type Lookups = import("./inputs.ts").Lookups;
type Row = Awaited<ReturnType<Lookups["held"]>>[number];

const row = (label: string, over: Partial<Row> = {}): Row =>
  ({
    marketId: `0x${label.length.toString(16)}`,
    providerEventId: "401",
    outcomeIndex: 1,
    side: "yes",
    label,
    league: "nfl",
    state: "OPEN",
    balance: "12500000",
    ...over,
  }) as Row;
const find = (held: Row[] = []): Lookups => ({
  side: () => Promise.resolve({ ok: true, providerEventId: "999", outcomeIndex: 0 }),
  teams: () => Promise.resolve(["Bears", "Lions"]),
  markets: () => Promise.resolve([{ marketId: "0xm", outcomeIndex: 0, priceBps: null }]),
  held: () => Promise.resolve(held),
});

void test("a sale is of the position held, not of the team's next game", async () => {
  const held = find([row("Chicago Bears to beat Detroit Lions")]);
  const sell = { team: "Bears", direction: "sell" };
  assert.deepEqual(await toolArgs("mantua_simulate_trade", { ...sell, all: true }, held), {
    providerEventId: "401",
    outcomeIndex: 1,
    amount: "12.5",
    direction: "sell",
  });
  // The other side of the same game is not the team named.
  await assert.rejects(
    toolArgs("mantua_simulate_trade", { team: "Lions", direction: "sell", all: true }, held),
    NotResolved,
  );
});

void test("two positions on one team are never guessed between", async () => {
  const held = find([row("Bears to beat Lions"), row("Bears to beat Packers")]);
  await assert.rejects(
    toolArgs("mantua_simulate_trade", { team: "Bears", direction: "sell" }, held),
    /more than one position/,
  );
});

void test("a league that is not the position's, a Draw, and a side that is not YES", async () => {
  const draw = row("Draw, Arsenal v Chelsea", { league: "epl" });
  const args = { team: "Arsenal", direction: "sell", all: true };
  await assert.rejects(toolArgs("mantua_simulate_trade", args, find([draw])), NotResolved);
  const right = await toolArgs("mantua_simulate_trade", { ...args, draw: true }, find([draw]));
  assert.equal(right["amount"], "12.5");
  await assert.rejects(
    toolArgs("mantua_simulate_trade", { ...args, draw: true, league: "nfl" }, find([draw])),
    NotResolved,
  );
});

void test("an id the model writes is dropped, and a market with no price sizes nothing", async () => {
  const ids = { providerEventId: "1", marketId: "0x1", outcomeIndex: 1 };
  assert.deepEqual(await toolArgs("get_team_stats", { team: "Bears", ...ids }, find()), {
    team: "Bears",
  });
  assert.deepEqual(await toolArgs("mantua_analyze_market", { team: "Bears", ...ids }, find()), {
    providerEventId: "999",
    outcomeIndex: 0,
  });
  await assert.rejects(
    toolArgs("mantua_size_position", { riskUsdc: 20, team: "Bears" }, find()),
    /no price/,
  );
});

void test("every tool of the existing chat is offered, under its name, with an object schema", () => {
  for (const t of TOOLS) {
    const s = specOf(t);
    assert.equal(s.name, t.name);
    assert.equal(s.inputSchema["type"], "object");
  }
});

void test("the user's own fields: each has a form in the gate, and a wrong one is dropped", () => {
  const planted = "SYNTHETIC-27-20";
  for (const tool of SPORTS_AGENT_VIEWS) {
    assert.ok(
      TOOLS.some((t) => t.name === tool),
      tool,
    );
    const out = {
      status: planted,
      received: planted,
      txHash: "0x1",
      filled: planted,
      failed: planted,
      totals: { trades: planted },
      wallet: { usdcBalance: planted },
      balances: [{ symbol: planted, balance: planted }],
    };
    const view = JSON.stringify(modelView(tool, "R1", "shown", ownFieldsOf(tool, out, false)));
    assert.ok(!view.includes(planted), `${tool}: ${view}`);
    assert.equal(ownFieldsOf(tool, out, true), undefined);
  }
});

void test("an exit rule says how much it may move, and needs a level", async () => {
  const held = find([row("Bears to beat Lions")]);
  const exit = (args: object) =>
    toolArgs("mantua_preview_action", { tool: "mantua_arm_exit", args }, held);
  const out = (await exit({ team: "Bears", takeProfitPct: 70 }))["args"] as object;
  assert.deepEqual(
    { ...out, marketId: "" },
    {
      marketId: "",
      side: "yes",
      takeProfitBps: 7000,
      capUsd: 1000,
    },
  );
  for (const bad of [{}, { takeProfitPct: 100 }, { takeProfitPct: 40, stopPct: 60 }])
    await assert.rejects(exit({ team: "Bears", ...bad }), NotResolved);
});

void test("a basket's Draw leg is labelled a Draw", async () => {
  const legs = [{ team: "Arsenal", draw: true, amount: 5 }];
  const out = (await toolArgs("mantua_simulate_basket", { legs }, find()))["legs"];
  assert.equal((out as { label: string }[])[0]?.label, "Draw (Arsenal)");
});

void test("a finished game's tokens do not stop a sale, and cannot be sold", async () => {
  const old = row("Bears to beat Packers", { state: "RESOLVED", providerEventId: "300" });
  const sell = { team: "Bears", direction: "sell", all: true };
  const out = await toolArgs(
    "mantua_simulate_trade",
    sell,
    find([row("Bears to beat Lions"), old]),
  );
  assert.equal(out["providerEventId"], "401");
  await assert.rejects(toolArgs("mantua_simulate_trade", sell, find([old])), /closed/);
  const both = find([row("Bears to beat Lions"), old]);
  assert.deepEqual(await toolArgs("mantua_get_position", { team: "Bears" }, both), {});
  const against = find([row("Bears to beat Lions", { side: "no" })]);
  await assert.rejects(toolArgs("mantua_simulate_trade", sell, against), /against the team/);
});

void test("an opponent the user named has to be the game found", async () => {
  const buy = (opponent: string) =>
    toolArgs("mantua_simulate_trade", { team: "Bears", opponent, direction: "buy" }, find());
  assert.equal((await buy("Detroit"))["providerEventId"], "999");
  await assert.rejects(buy("Packers"), /not against Packers/);
  const held = find([
    row("Bears to beat Lions"),
    row("Bears to beat Packers", { marketId: "0xp" }),
  ]);
  const one = { team: "Bears", opponent: "Packers" };
  assert.deepEqual(await toolArgs("mantua_get_position", one, held), { marketId: "0xp" });
});

void test("a team of another league is never taken for an NFL one", async () => {
  const asked: string[] = [];
  const side = sideFinder(
    (name) => {
      asked.push(name);
      return Promise.resolve({
        status: "ok",
        teamSide: "home",
        game: { providerEventId: "1" },
      });
    },
    (team) =>
      Promise.resolve(
        /miami|heat|bulls|panthers|louis|diego|oakland/i.test(team)
          ? {
              status: "ok",
              providerEventId: "2",
              league: "nba",
              teamSide: "away",
              team,
              threeWay: false,
            }
          : { status: "not_found" },
      ),
  );
  for (const team of ["Miami Heat", "Chicago Bulls", "Florida Panthers"]) {
    const r = await side(team, undefined, false);
    assert.equal(r.ok && r.providerEventId, "2", team);
    assert.equal((await side(team, "nfl", false)).ok, false, team);
  }
  assert.deepEqual(asked, []);
  for (const team of ["Bears", "Chicago", "KC Chiefs", "NY Giants", "Raiders"])
    assert.equal((await side(team, undefined, false)).ok, true, team);
  assert.deepEqual(asked, [
    "Chicago Bears",
    "Chicago Bears",
    "Kansas City Chiefs",
    "New York Giants",
    "Las Vegas Raiders",
  ]);
  const refused = ["New York", "Miami", "Springfield Isotopes"];
  for (const team of [...refused, "St. Louis", "St Louis", "San Diego", "Oakland", "LA"])
    assert.equal((await side(team, undefined, false)).ok, false, team);
});

void test("ids inside a leg or a previewed action are dropped", async () => {
  const send = { to: "0x1", token: "USDC", amount: "5", marketId: "0xbad" };
  const out = await toolArgs("mantua_preview_action", { tool: "send", args: send }, find());
  assert.doesNotMatch(JSON.stringify(out), /0xbad/);
});

void test("a previewed job is in the form its tool takes", async () => {
  const of = async (tool: string, args: object) =>
    (await toolArgs("mantua_preview_action", { tool, args }, find()))["args"];
  assert.deepEqual(await of("fund_job", { jobId: 7, amountUsdc: 12.5 }), {
    jobId: "7",
    amountUsdc: "12.5",
  });
  assert.deepEqual(await of("settle_job", { jobId: "7", reason: "good work" }), { jobId: "7" });
});

void test("the model is told an unanswered order is unconfirmed, not failed", () => {
  const out = {
    filled: 1,
    failed: 2,
    legs: [
      { status: "filled" },
      { status: "failed", outcomeUnknown: true, error: "Bad Gateway" },
      { status: "failed", error: "This market is closed." },
    ],
  };
  const given = ownFieldsOf("mantua_execute_basket", out, false);
  assert.deepEqual(given, { filled: 1, failed: 1, unconfirmed: 1 });
  const view = JSON.stringify(modelView("mantua_execute_basket", "R1", "done", given));
  assert.match(view, /unconfirmed/);
});
