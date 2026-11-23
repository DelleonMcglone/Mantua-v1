/**
 * Task 030 — a research run as markdown: the run's status and pinned
 * versions, each new finding version with its sources, tiers, times and
 * both checks, the rejected proposals with their reasons, the conflicts
 * with both sides, the summaries with their citations, and the rule
 * actions. It states what the run holds and nothing else. Pure.
 */

import type { RunReport } from "./run.ts";

const iso = (ms: number | null): string => (ms === null ? "—" : new Date(ms).toISOString());
const cell = (s: string): string => s.replaceAll("|", "\\|");

/** @param r a run report */
export function renderRun(r: RunReport): string[] {
  return [
    `# Research run ${r.runId}`,
    "",
    `Status: ${r.status} (${r.detail}). Accepted ${String(r.accepted)} proposals, rejected ${String(r.rejected.length)}; ${String(r.newVersions.length)} new finding versions.`,
    "",
    "## Findings",
    "",
    "| Finding | Claim | Type | Sources | Published | In Mantua | Priced | Importance |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...r.newVersions.map(
      (f) =>
        `| ${f.key} v${String(f.version)}${f.status === "retracted" ? " (retracted)" : ""} | ${cell(f.claim)} | ${f.type} | ${cell(f.sources.map((s) => `${s.outlet} (${s.tier}): "${s.excerpt}"`).join("; "))} | ${iso(f.publishedMs)} | ${f.inMantua.reflected}: ${cell(f.inMantua.detail)} | ${f.priced.judgement}${f.priced.movePoints === null ? "" : ` (${String(f.priced.movePoints)})`} | ${f.importance} |`,
    ),
    "",
    "## Rejected proposals",
    "",
    ...(r.rejected.length
      ? r.rejected.map((x) => `- ${x.claim}: ${x.reasons.join("; ")}`)
      : ["None."]),
    "",
    "## Conflicts",
    "",
    ...(r.conflicts.length
      ? r.conflicts.map(
          (c) =>
            `- ${c.keys[0]} v${String(c.versions[0])} against ${c.keys[1]} v${String(c.versions[1])} (${c.gameId}): ${c.status}${c.preferred ? `, preferred ${c.preferred}` : ""}. ${c.why}.`,
        )
      : ["None."]),
    "",
    "## Summaries",
    "",
    ...r.summaries.flatMap((s) => [
      `**${s.kind === "slate" ? "Slate" : s.gameIds.join(", ")}** (written by ${s.summary.writer}${s.summary.rejected.length ? `; the model's summary was not used: ${s.summary.rejected.slice(0, 3).join("; ")}` : ""})`,
      "",
      ...(s.summary.sentences.length
        ? s.summary.sentences.map((x) => `- ${x.text} [${x.findingIds.join(", ")}]`)
        : ["- No findings."]),
      "",
    ]),
    "## Actions",
    "",
    ...(r.actions.length
      ? r.actions.map(
          (a) =>
            `- ${a.rule} ${a.kind} on ${a.gameId} from ${a.findingKey}${"contractId" in a ? ` (${a.contractId} ${a.side})` : ""}`,
        )
      : ["None."]),
    "",
  ];
}
