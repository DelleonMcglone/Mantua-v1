/**
 * Task 030 — one research run, end to end: the agent reads approved
 * sources for the scope and proposes findings; the runtime validates
 * them, merges duplicates, versions them against what is stored, adds the
 * "already in Mantua" and "already priced" checks and the importance,
 * finds conflicts, writes the game (and slate) summaries, applies the
 * decision rules, and records everything. A failed agent run records the
 * run and nothing else. Nothing here touches a model input or an order.
 */

import { randomUUID } from "node:crypto";
import type { DB } from "../../db/client.ts";
import { researchRuns } from "../../db/schema/research.ts";
import type { InjuryRow } from "../adjust/injuries.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import type { ResearchReaders } from "./agent/executor.ts";
import { SUMMARY_PROMPT_VERSION } from "./agent/prompt.ts";
import { DEFAULT_BUDGET, runFindingsAgent, type ModelClient } from "./agent/runtime.ts";
import { SOURCES_VERSION } from "./approved.ts";
import { inMantua, priced } from "./checks.ts";
import { detectConflicts } from "./conflicts.ts";
import type { Crosswalk } from "./linking.ts";
import { actionsFor, importanceOf, RULES_VERSION, type Action, type OpenCall } from "./rules.ts";
import { latestFindings, saveFindings, saveOutcome, saveRecords, type Stored } from "./store.ts";
import { summarize, type Summary } from "./summary.ts";
import type { Budget, Scope } from "./types.ts";
import { validateProposal, type Draft, type Rejected } from "./validate.ts";
import { assignVersions } from "./versioning.ts";

export interface RunDeps {
  client: ModelClient;
  readers: ResearchReaders;
  crosswalk: Crosswalk;
  games: readonly CanonicalGame[];
  injuryRows: readonly InjuryRow[];
  openCalls(gameIds: readonly string[]): Promise<OpenCall[]>;
}
export interface RunReport {
  runId: string;
  status: string;
  detail: string;
  accepted: number;
  rejected: Rejected[];
  newVersions: Stored[];
  conflicts: ReturnType<typeof detectConflicts>;
  summaries: { kind: "game" | "slate"; gameIds: string[]; summary: Summary }[];
  actions: Action[];
}

/**
 * @param db the Drizzle client
 * @param deps the model client, readers and reference data
 * @param scope one game or a slate, with as_of
 * @param budget the runtime limits
 * @param now the clock
 */
export async function runResearch(
  db: DB,
  deps: RunDeps,
  scope: Scope,
  budget: Budget = DEFAULT_BUDGET,
  now: () => number = Date.now,
): Promise<RunReport> {
  const runId = `RR-${randomUUID()}`;
  const started = now();
  const agent = await runFindingsAgent(scope, deps.client, deps.readers, budget, now);
  const drafts: Draft[] = [];
  const rejected: Rejected[] = [];
  for (const p of agent.output?.findings ?? []) {
    const v = validateProposal(p, agent.retrieved, deps.crosswalk, deps.games, agent.suspicious);
    if (v.ok) drafts.push(v.draft);
    else rejected.push(v.rejected);
  }
  const report: RunReport = {
    runId,
    status: agent.status,
    detail: agent.detail,
    accepted: 0,
    rejected,
    newVersions: [],
    conflicts: [],
    summaries: [],
    actions: [],
  };
  if (agent.status === "ok") {
    const at = scope.asOfMs;
    const before = await latestFindings(db, scope.gameIds);
    const versions = assignVersions(drafts, new Map(before.map((f) => [f.key, f])));
    report.newVersions = versions.map((v) => {
      const positions = v.entities.playerIds.map(
        (id) => deps.crosswalk.byGsis.get(id)?.position ?? "",
      );
      const market = v.entities.gameIds[0] ? deps.readers.market(v.entities.gameIds[0], at) : null;
      return {
        ...v,
        inMantua: inMantua(v, deps.injuryRows, deps.games, at),
        priced: priced(v.publishedMs, market?.series ?? [], market?.venue ?? null, at),
        importance: importanceOf(v, positions),
        recordedMs: now(),
      };
    });
    report.accepted = drafts.length;
    await saveRecords(db, runId, [...agent.retrieved.values()], agent.suspicious);
    await saveFindings(db, runId, report.newVersions);
    const latest = new Map(before.map((f) => [f.key, f]));
    for (const v of report.newVersions) latest.set(v.key, v);
    const all = [...latest.values()];
    report.conflicts = detectConflicts(all);
    for (const gameId of scope.gameIds) {
      const mine = all.filter((f) => f.entities.gameIds.includes(gameId));
      const conflicts = report.conflicts.filter((c) => c.gameId === gameId);
      report.summaries.push({
        kind: "game",
        gameIds: [gameId],
        summary: await summarize(mine, conflicts, deps.client),
      });
    }
    if (scope.kind === "slate")
      report.summaries.push({
        kind: "slate",
        gameIds: scope.gameIds,
        summary: await summarize(all, report.conflicts, deps.client),
      });
    const kickoffs = new Map(deps.games.map((g) => [g.gameId, g.kickoffMs]));
    const calls = await deps.openCalls(scope.gameIds);
    report.actions = report.newVersions.flatMap((f) =>
      actionsFor(f, f.importance, kickoffs, calls),
    );
    await saveOutcome(db, runId, report.conflicts, report.summaries, report.actions);
  }
  await db.insert(researchRuns).values({
    id: runId,
    startedAt: new Date(started),
    finishedAt: new Date(now()),
    asOf: new Date(scope.asOfMs),
    scope,
    model: agent.model,
    promptVersion: agent.promptVersion,
    summaryPromptVersion: SUMMARY_PROMPT_VERSION,
    sourcesVersion: SOURCES_VERSION,
    rulesVersion: RULES_VERSION,
    budget,
    usage: agent.usage,
    status: agent.status,
    detail: agent.detail,
    proposals: agent.output?.findings.length ?? 0,
    accepted: report.accepted,
    rejected,
  });
  return report;
}
