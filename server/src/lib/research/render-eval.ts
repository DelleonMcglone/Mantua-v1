/**
 * Task 030 — the evaluation report as markdown: faithfulness counts and
 * failures, the timeliness table, and the hand-check sheet with blank
 * columns (accurate, entities right, attribution right, notes) for the
 * person checking. Pure.
 */

import type { faithfulness, timeliness } from "./eval.ts";
import type { Crosswalk } from "./linking.ts";
import type { Stored } from "./store-read.ts";

const cell = (s: string): string => s.replaceAll("|", "\\|");
const iso = (ms: number | null): string => (ms === null ? "—" : new Date(ms).toISOString());

/**
 * @param faith the faithfulness result
 * @param time the timeliness result
 * @param sample the hand-check sample
 * @param cw the roster crosswalk, for player names
 * @param versions how many finding versions are stored
 */
export function renderEval(
  faith: ReturnType<typeof faithfulness>,
  time: ReturnType<typeof timeliness>,
  sample: readonly Stored[],
  cw: Crosswalk,
  versions: number,
): string[] {
  const name = (id: string) => cw.byGsis.get(id)?.name ?? id;
  return [
    "# Research evaluation (Task 030)",
    "",
    `${String(versions)} finding versions stored; ${String(faith.findings.n)} findings (latest versions).`,
    "",
    "## Faithfulness",
    "",
    `Findings supported by their excerpts: ${String(faith.findings.passed)} of ${String(faith.findings.n)}. Summary sentences failing their citations: ${String(faith.sentences.failed)} of ${String(faith.sentences.n)}.`,
    "",
    ...faith.findings.failures.map((f) => `- ${f.key}: ${f.problems.join("; ")}`),
    ...faith.sentences.failures.map((p) => `- summary: ${p}`),
    "",
    "## Timeliness (quarterbacks ruled out, against the official report)",
    "",
    `Events: ${String(time.events.length)}; surfaced ${String(time.surfaced)}, missed ${String(time.missed)}, before the official release ${String(time.beforeOfficial)}. Median ${time.medianMinutes === null ? "—" : `${String(time.medianMinutes)} minutes`} (negative is earlier).`,
    "",
    "| Event | Official release | First finding | Minutes |",
    "| --- | --- | --- | --- |",
    ...time.events.map(
      (e) =>
        `| ${cell(e.label)} | ${iso(e.officialMs)} | ${iso(e.firstSeenMs)} | ${e.minutes === null ? "missed" : String(e.minutes)} |`,
    ),
    "",
    "## Hand check",
    "",
    "| # | Finding | Type | Claim | Players | Games | Sources and excerpts | Accurate | Entities right | Attribution right | Notes |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...sample.map(
      (f, i) =>
        `| ${String(i + 1)} | ${f.key} v${String(f.version)} | ${f.type} | ${cell(f.claim)} | ${f.entities.playerIds.map(name).join(", ")} | ${f.entities.gameIds.join(", ")} | ${cell(f.sources.map((s) => `${s.outlet} (${s.tier}) ${s.url ?? ""}: "${s.excerpt}"`).join("; "))} |  |  |  |  |`,
    ),
    "",
  ];
}
