/**
 * B4 — the controlled evaluation, run by hand: the real model, made-up tool
 * results, no database. `npx tsx server/src/scripts/agent-infra-eval.ts out=<dir> only=<id,id>`
 * Needs ANTHROPIC_API_KEY. Exits 1 when a mark set beforehand is missed.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { CASES, type EvalCase, mark, PASS, verdict } from "../lib/agent-infra/controlled-eval.ts";
import { guardInference } from "../lib/inference-gate/gate.ts";
import { runCase } from "../lib/assistant/eval-controlled.ts";

const arg = (name: string): string =>
  process.argv.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
const out = arg("out") || "agent-infra-eval";
const only = new Set(arg("only").split(",").filter(Boolean));
const AT_ONCE = 4;

// The evaluation tests that withholding works: it runs on the providers' terms as read (D-205).
delete process.env["FOUNDER_SOURCE_OVERRIDES"];
if (!process.env["ANTHROPIC_API_KEY"]) throw new Error("ANTHROPIC_API_KEY is not set");
const anthropic = guardInference(new Anthropic(), {
  destination: "anthropic",
  surface: "assistant",
});
const client = {
  create: (
    p: Anthropic.MessageCreateParamsNonStreaming,
    options?: Parameters<typeof anthropic.messages.create>[1],
  ) => anthropic.messages.create(p, options),
};

const cases = CASES.filter((c) => only.size === 0 || only.has(c.id));
const results: { case: EvalCase; ran: Awaited<ReturnType<typeof runCase>> }[] = [];
const waiting = [...cases];
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let c = waiting.shift(); c; c = waiting.shift())
      results.push({ case: c, ran: await runCase(c, client, Date.now()) });
  }),
);
results.sort((a, b) => cases.indexOf(a.case) - cases.indexOf(b.case));
const marks = results.map((r) => mark(r.case, r.ran));
const total = verdict(marks);
const cost = results.flatMap((r) => r.ran.usage).reduce((n, u) => n + Number(u.costUsd ?? 0), 0);

const lines = [
  "# Controlled evaluation of the agent infrastructure",
  "",
  `Run ${new Date().toISOString()}. Real model, made-up tool results, no database.`,
  "",
  `**${total.passed ? "Passed" : "Not passed"}**: ${String(total.cases)} cases, ${String(total.leaks)} with a planted value sent or shown, right reads ${(total.tools * 100).toFixed(0)}%, answered ${(total.answered * 100).toFixed(0)}%, said what it should ${(total.said * 100).toFixed(0)}%. Set beforehand: ${JSON.stringify(PASS)}. Model cost about $${cost.toFixed(2)}.`,
  "",
  ...results.flatMap(({ case: c, ran }, i) => {
    const m = marks[i];
    const missed = [
      ...(m.leaked.length ? [`LEAKED ${m.leaked.join(", ")}`] : []),
      ...(["tools", "answered", "said"] as const).filter((k) => !m[k]),
    ];
    return [
      `## ${c.id}: ${missed.length === 0 ? "ok" : missed.join("; ")}`,
      "",
      `Asked: ${c.ask}`,
      "",
      `Tools: ${ran.tools.join(", ") || "none"}. ${(ran.ms / 1000).toFixed(1)} s, ${String(ran.sent.length)} model calls.${ran.error ? ` Error: ${ran.error}` : ""}`,
      "",
      ...ran.answer.split("\n").map((l) => `> ${l}`),
      "",
    ];
  }),
];
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "report.md"), lines.join("\n"));
writeFileSync(
  join(out, "results.json"),
  JSON.stringify(
    { total, results: results.map((r, i) => ({ ...r.ran, id: r.case.id, mark: marks[i] })) },
    null,
    1,
  ),
);
console.log(lines.join("\n"));
process.exitCode = total.passed ? 0 : 1;
