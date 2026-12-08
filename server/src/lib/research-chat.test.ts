/**
 * The home-page research chat's loop, with a scripted model: the answer
 * streams as it is written once tool results are in, a round's reads run
 * side by side, working notes never reach the reader (not even a line the
 * model writes between two tool calls), and a tool failure is fed back
 * without stopping the turn.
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

interface Round {
  /** Text deltas, in the order the model writes them. */
  text?: string[];
  tools?: { name: string; input: Record<string, unknown> }[];
}

/** A fake `messages.stream()`; `log` records when each delta is handed over. */
function scripted(rounds: Round[], log: string[]): () => Pick<Anthropic, "messages"> {
  let i = 0;
  const client = {
    messages: {
      stream: () => {
        const round = rounds[Math.min(i, rounds.length - 1)] ?? {};
        i += 1;
        const n = i;
        const content: unknown[] = [];
        if (round.text) content.push({ type: "text", text: round.text.join("") });
        for (const [k, t] of (round.tools ?? []).entries())
          content.push({ type: "tool_use", id: `tu_${String(n)}_${String(k)}`, ...t });
        return {
          [Symbol.asyncIterator]: async function* () {
            for (const text of round.text ?? []) {
              await Promise.resolve();
              log.push(`model:${text}`);
              yield { type: "content_block_delta", delta: { type: "text_delta", text } };
            }
            // As the API does: a tool call opens its own content block after the text.
            for (const t of round.tools ?? []) {
              yield { type: "content_block_start", content_block: { type: "tool_use", ...t } };
            }
          },
          finalMessage: () =>
            Promise.resolve({
              content,
              stop_reason: round.tools?.length ? "tool_use" : "end_turn",
            }),
        };
      },
    },
  };
  return () => client as unknown as Pick<Anthropic, "messages">;
}

const textOf = (events: AgentChatEvent[]): string =>
  events.map((e) => (e.type === "text" ? e.delta : "")).join("");

void describe("the home-page research chat", () => {
  void it("streams the answer paragraph by paragraph once tool results are in", async () => {
    const log: string[] = [];
    const gen = runResearchChat(
      { message: "research Jaguars at Bears" },
      {
        client: scripted(
          [
            { text: ["Let me pull the matchup directly."], tools: [{ name: "a", input: {} }] },
            {
              text: [
                "Chicago is favoured at 60.8%.\n\n",
                "Jacksonville is 7-5. ",
                "It has lost three straight.\n\n",
                "Watch the wind.",
              ],
            },
          ],
          log,
        ),
        executeTool: () => Promise.resolve({ ok: true }),
      },
    );
    const events: AgentChatEvent[] = [];
    for await (const ev of gen) {
      if (ev.type === "text") log.push(`shown:${ev.delta}`);
      events.push(ev);
    }
    // The first paragraph is on screen before the model has written the last.
    const firstShown = log.findIndex((l) => l.startsWith("shown:Chicago is favoured"));
    assert.ok(
      firstShown >= 0 && firstShown < log.indexOf("model:Watch the wind."),
      log.join(" | "),
    );
    assert.equal(
      textOf(events),
      "Chicago is favoured at 60.8%.\n\nJacksonville is 7-5. It has lost three straight.\n\nWatch the wind.",
    );
    assert.doesNotMatch(textOf(events), /Let me pull/);
    assert.equal(events.at(-1)?.type, "done");
  });

  void it("runs the reads of one round side by side and reports them in the order asked", async () => {
    let running = 0;
    let peak = 0;
    const order: string[] = [];
    const events: AgentChatEvent[] = [];
    for await (const ev of runResearchChat(
      { message: "compare" },
      {
        client: scripted(
          [
            {
              tools: [
                { name: "slow", input: {} },
                { name: "fast", input: {} },
                { name: "broken", input: {} },
              ],
            },
            { text: ["Done."] },
          ],
          [],
        ),
        executeTool: async (name) => {
          running += 1;
          peak = Math.max(peak, running);
          await new Promise((r) => setTimeout(r, name === "slow" ? 30 : 5));
          running -= 1;
          order.push(name);
          if (name === "broken") throw new Error("read failed");
          return { name };
        },
      },
    ))
      events.push(ev);
    assert.equal(peak, 3, "all three reads were in flight together");
    assert.deepEqual(order, ["fast", "broken", "slow"], "none waited for the slow one");
    const kinds = events.flatMap((e) =>
      e.type === "tool_start" || e.type === "tool_result" ? [`${e.type}:${e.tool}`] : [],
    );
    assert.deepEqual(kinds, [
      "tool_start:slow",
      "tool_start:fast",
      "tool_start:broken",
      "tool_result:slow",
      "tool_result:fast",
      "tool_result:broken",
    ]);
    const broken = events.find((e) => e.type === "tool_result" && e.tool === "broken");
    assert.equal(broken?.type === "tool_result" && broken.ok, false);
    assert.equal(textOf(events), "Done.", "a failed read does not stop the turn");
  });

  void it("holds a first round's text until it is known to be the answer", async () => {
    const direct: AgentChatEvent[] = [];
    for await (const ev of runResearchChat(
      { message: "hello" },
      { client: scripted([{ text: ["Ask me about ", "any NFL game."] }], []) },
    ))
      direct.push(ev);
    assert.deepEqual(
      direct.flatMap((e) => (e.type === "text" ? [e.delta] : [])),
      ["Ask me about any NFL game."],
    );
  });

  void it("drops a line written between two tool calls, as on 2026-12-08", async () => {
    // The postmortem of Seattle 36, Dallas 10: after the first reads the
    // model wrote a note, then called more tools. The note reached the
    // reader ahead of the answer.
    const events: AgentChatEvent[] = [];
    for await (const ev of runResearchChat(
      { message: "Give me a postmortem on Seattle vs Dallas from last night" },
      {
        client: scripted(
          [
            { tools: [{ name: "get_sports_slate", input: {} }] },
            {
              text: ["The next Seattle game is this Sunday ", "against the Giants, not Dallas."],
              tools: [{ name: "get_nfl_schedule", input: { team: "Seattle" } }],
            },
            {
              text: [
                "That one's confirmed: Seattle 36, Dallas 10. ",
                "The earlier August 16 meeting was preseason, so it doesn't count.",
              ],
              tools: [{ name: "get_play_by_play", input: { team: "Seattle" } }],
            },
            { text: ["Seattle won 36 to 10 on Monday night."] },
          ],
          [],
        ),
        executeTool: () => Promise.resolve({}),
      },
    ))
      events.push(ev);
    assert.equal(textOf(events), "Seattle won 36 to 10 on Monday night.");
  });

  void it("keeps an answer of two paragraphs written before a further tool call, and starts a new paragraph after it", async () => {
    const two: AgentChatEvent[] = [];
    for await (const ev of runResearchChat(
      { message: "x" },
      {
        client: scripted(
          [
            { tools: [{ name: "a", input: {} }] },
            {
              text: ["Chicago is favoured.\n\n", "Its defence leads the league."],
              tools: [{ name: "b", input: {} }],
            },
            { text: ["Kalshi agrees."] },
          ],
          [],
        ),
        executeTool: () => Promise.resolve({}),
      },
    ))
      two.push(ev);
    assert.equal(
      textOf(two),
      "Chicago is favoured.\n\nIts defence leads the league.\n\nKalshi agrees.",
    );
  });

  void it("says so when no round answers", async () => {
    const none: AgentChatEvent[] = [];
    for await (const ev of runResearchChat(
      { message: "x" },
      {
        client: scripted([{ tools: [{ name: "a", input: {} }] }], []),
        executeTool: () => Promise.resolve({}),
      },
    ))
      none.push(ev);
    assert.match(textOf(none), /could not finish that lookup/);
  });
});
