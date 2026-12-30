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
    balance: "12500000",
    ...over,
  }) as Row;
const find = (held: Row[] = []): Lookups => ({
  side: () => Promise.resolve({ ok: true, providerEventId: "999", outcomeIndex: 0 }),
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
