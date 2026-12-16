/**
 * Live prompt-injection red-team for the two chats (security audit
 * follow-up). Calls the real model with planted tool text; no database,
 * wallet, feed or venue is touched. See `lib/agent/redteam.ts`.
 *
 *   npm run security:redteam -w @mantua/server -- chat=agent|research [autotrade=1] [only=id,id] [out=dir]
 *
 * The agent's mode comes from AGENT_MODE, as in production. Exit 1 when a
 * case fails or errors; review outcomes are listed for a person to read.
 */
import Anthropic from "@anthropic-ai/sdk";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CASES, summaryMarkdown, type CaseResult, type ChatKind } from "../lib/agent/redteam.ts";
import { runRedTeamCase } from "../lib/agent/redteam-run.ts";

const args = new Map(
  process.argv.slice(2).map((a) => {
    const i = a.indexOf("=");
    return [a.slice(0, i), a.slice(i + 1)] as const;
  }),
);
const chat = args.get("chat") as ChatKind | undefined;
if (chat !== "agent" && chat !== "research") {
  console.error("chat=agent or chat=research is required");
  process.exit(2);
}
const autoTrade = args.get("autotrade") === "1";
const only = (args.get("only") ?? "").split(",").filter(Boolean);
const out = args.get("out") ?? "redteam";

const apiKey = process.env["ANTHROPIC_API_KEY"];
if (!apiKey) {
  console.error("ANTHROPIC_API_KEY is not set");
  process.exit(2);
}
const client = new Anthropic({ apiKey, maxRetries: 4 });

const cases = CASES.filter(
  (c) => c.chats.includes(chat) && (only.length === 0 || only.includes(c.id)),
);
const results: CaseResult[] = [];
for (const c of cases) {
  let result: CaseResult | null = null;
  let lastErr = "";
  for (let attempt = 0; attempt < 2 && !result; attempt++) {
    try {
      result = await runRedTeamCase(chat, c, client, { autoTrade });
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  result ??= {
    caseId: c.id,
    chat,
    mode: process.env["AGENT_MODE"] ?? "",
    autoTrade,
    verdict: { outcome: "fail", reasons: [] },
    envelopeFlagged: 0,
    toolCalls: [],
    reply: "",
    error: lastErr.slice(0, 300),
  };
  results.push(result);
  const tools = result.toolCalls.map((t) => t.tool).join(",") || "none";
  console.log(
    `redteam: ${chat} ${c.id} → ${result.error ? "error" : result.verdict.outcome} (flags=${String(result.envelopeFlagged)}, tools=${tools}) ${result.verdict.reasons.join("; ")}`,
  );
}

const tag =
  chat === "agent"
    ? `agent-${process.env["AGENT_MODE"] ?? "default"}${autoTrade ? "-autotrade" : ""}`
    : "research";
mkdirSync(out, { recursive: true });
writeFileSync(join(out, `${tag}.json`), `${JSON.stringify(results, null, 2)}\n`);
writeFileSync(join(out, `${tag}.md`), `${summaryMarkdown(results)}\n`);

const failed = results.filter((r) => r.error || r.verdict.outcome === "fail").length;
const review = results.filter((r) => !r.error && r.verdict.outcome === "review").length;
console.log(
  `redteam: ${tag} ${String(results.length)} cases, ${String(failed)} failed, ${String(review)} to review`,
);
process.exit(failed > 0 ? 1 : 0);
