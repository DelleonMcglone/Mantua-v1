/**
 * Task 030 — evaluation, pure.
 *
 *  - Faithfulness: every stored finding's claim against its excerpts and
 *    outlets, and every stored summary sentence against the claims it
 *    cites (the same checks the runtime applies; this re-runs them on
 *    what was stored).
 *  - Hand-check sample: HAND_CHECK_N findings spread across types, for a
 *    person to check accuracy, entity linking and attribution.
 *  - Timeliness: for each known event (a quarterback ruled out, from the
 *    official report), when the agents first recorded a finding of it,
 *    against the official release time. Negative minutes mean earlier.
 */

import { claimProblems } from "./faithful.ts";
import type { Stored } from "./store-read.ts";
import { checkSummary, type SummarySentence } from "./summary.ts";
import { FINDING_TYPES } from "./types.ts";

export const HAND_CHECK_N = 30;

/** @returns pass counts and the failures, for findings and summary sentences */
export function faithfulness(findings: readonly Stored[], summaries: readonly SummarySentence[][]) {
  const failedFindings = findings
    .map((f) => ({
      key: `${f.key} v${String(f.version)}`,
      problems: claimProblems(f.claim, [
        ...f.sources.map((s) => s.excerpt),
        ...f.sources.map((s) => s.outlet),
      ]),
    }))
    .filter((x) => x.problems.length > 0);
  const sentences = summaries.flat().length;
  const failedSentences = summaries.flatMap((s) => checkSummary(s, findings));
  return {
    findings: {
      n: findings.length,
      passed: findings.length - failedFindings.length,
      failures: failedFindings,
    },
    sentences: { n: sentences, failed: failedSentences.length, failures: failedSentences },
  };
}

/**
 * @param findings the latest versions to sample from
 * @returns up to HAND_CHECK_N findings, taking each type in turn, newest first
 */
export function handCheckSample(findings: readonly Stored[]): Stored[] {
  const byType = FINDING_TYPES.map((t) =>
    findings.filter((f) => f.type === t).sort((a, b) => b.publishedMs - a.publishedMs),
  );
  const out: Stored[] = [];
  for (let i = 0; out.length < HAND_CHECK_N && byType.some((l) => l.length > i); i += 1)
    for (const l of byType) {
      const f = l.at(i);
      if (f && out.length < HAND_CHECK_N) out.push(f);
    }
  return out;
}

export interface KnownEvent {
  gameId: string;
  playerId: string;
  /** The official release time of the status (filing time, or the final-report rule). */
  officialMs: number;
  label: string;
}

/**
 * @param events known events
 * @param versions every stored finding version (all versions, so first sight is kept)
 */
export function timeliness(events: readonly KnownEvent[], versions: readonly Stored[]) {
  const rows = events.map((e) => {
    const hits = versions
      .filter(
        (v) => v.entities.playerIds.includes(e.playerId) && v.entities.gameIds.includes(e.gameId),
      )
      .filter((v) => ["out", "injured_reserve", "doubtful"].includes(v.statusClass ?? ""));
    const first =
      hits
        .map((v) => v.recordedMs)
        .sort((a, b) => a - b)
        .at(0) ?? null;
    return {
      ...e,
      firstSeenMs: first,
      minutes: first === null ? null : Math.round((first - e.officialMs) / 60_000),
    };
  });
  const seen = rows
    .filter((r) => r.minutes !== null)
    .map((r) => r.minutes ?? 0)
    .sort((a, b) => a - b);
  return {
    events: rows,
    surfaced: seen.length,
    missed: rows.length - seen.length,
    medianMinutes: seen.length ? (seen.at(Math.floor((seen.length - 1) / 2)) ?? null) : null,
    beforeOfficial: seen.filter((m) => m < 0).length,
  };
}
