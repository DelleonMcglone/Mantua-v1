/**
 * The home-page chat and the leagues that have a schedule but no market:
 * the model is offered `get_league_schedule` for every such league and
 * never for the NFL, is told the facts-only rule, and a call that names
 * the NFL is turned back by the real tool without a database read.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { runResearchChat } = await import("./research-chat.ts");
type AgentChatEvent = import("./agent-chat.ts").AgentChatEvent;

interface Sent {
  system?: { text: string }[];
  tools?: { name: string; input_schema: { properties?: Record<string, { enum?: string[] }> } }[];
}

/** A model that calls one tool, then answers; `sent` keeps what it was given. */
function scripted(
  call: { name: string; input: Record<string, unknown> },
  sent: Sent[],
): () => Pick<Anthropic, "messages"> {
  let round = 0;
  const client = {
    messages: {
      stream: (params: Sent) => {
        sent.push(params);
        round += 1;
        const first = round === 1;
        const content = first
          ? [{ type: "tool_use", id: "tu_1", ...call }]
          : [{ type: "text", text: "Done." }];
        return {
          [Symbol.asyncIterator]: async function* () {
            await Promise.resolve();
            if (first) yield { type: "content_block_start", content_block: content[0] };
            else
              yield { type: "content_block_delta", delta: { type: "text_delta", text: "Done." } };
          },
          finalMessage: () =>
            Promise.resolve({ content, stop_reason: first ? "tool_use" : "end_turn" }),
        };
      },
    },
  };
  return () => client as unknown as Pick<Anthropic, "messages">;
}

async function run(call: { name: string; input: Record<string, unknown> }) {
  const sent: Sent[] = [];
  const events: AgentChatEvent[] = [];
  for await (const ev of runResearchChat(
    { message: "when do the Celtics play" },
    { client: scripted(call, sent) },
  )) {
    events.push(ev);
  }
  return { sent, events };
}

void describe("the home-page chat and the schedule leagues", () => {
  void it("offers the schedule tool for the other leagues, never the NFL, with the odds-not-forecast rule", async () => {
    const { sent } = await run({ name: "get_league_schedule", input: { league: "nfl" } });
    const tool = sent[0]?.tools?.find((t) => t.name === "get_league_schedule");
    assert.ok(tool, "get_league_schedule is offered");
    const leagues = tool.input_schema.properties?.["league"]?.enum ?? [];
    assert.equal(leagues.includes("nfl"), false);
    for (const id of ["nba", "nhl", "mlb", "wnba", "ncaaf", "ncaam", "epl", "ucl"]) {
      assert.equal(leagues.includes(id), true, id);
    }
    const system = (sent[0]?.system ?? []).map((b) => b.text).join("\n");
    assert.match(system, /get_league_schedule/);
    assert.match(
      system,
      /Never give Mantua's own probability, a pick, a lean or an edge for a game in these leagues/,
    );
    // Odds are allowed only as the book's or the market's.
    assert.match(system, /bookLine from get_league_schedule, named as that sportsbook's odds/);
    // The NFL tools are still there and unchanged in name.
    for (const name of ["get_nfl_schedule", "get_sports_slate"]) {
      assert.ok(
        sent[0]?.tools?.some((t) => t.name === name),
        name,
      );
    }
  });

  void it("turns an NFL call back to the NFL tools without reading anything", async () => {
    const { events } = await run({ name: "get_league_schedule", input: { league: "nfl" } });
    const result = events.find((e) => e.type === "tool_result");
    assert.ok(result?.ok);
    assert.match(JSON.stringify(result.data), /get_nfl_schedule/);
    assert.equal(events.at(-1)?.type, "done");
  });
});

void describe("the home-page chat and the Featured Matchup (P88)", () => {
  void it("offers get_featured_matchup with the rule that it is not a forecast", async () => {
    const { sent } = await run({ name: "get_league_schedule", input: { league: "nfl" } });
    assert.ok(sent[0]?.tools?.some((t) => t.name === "get_featured_matchup"));
    const system = (sent[0]?.system ?? []).map((b) => b.text).join("\n");
    assert.match(system, /call get_featured_matchup/);
    assert.match(system, /never call it the most likely upset, a good bet or the best value/);
  });
});

void describe("the home-page chat and today's leagues (P90)", () => {
  void it("offers get_today_across_leagues with its rule", async () => {
    const { sent } = await run({ name: "get_league_schedule", input: { league: "nfl" } });
    assert.ok(sent[0]?.tools?.some((t) => t.name === "get_today_across_leagues"));
    const system = (sent[0]?.system ?? []).map((b) => b.text).join("\n");
    assert.match(system, /call get_today_across_leagues first/);
  });
});
