/**
 * Task 021 + Task 030 — the thesis's "External evidence" section, built
 * only from research findings (Task 030), kept apart from Mantua's
 * numbers. Each sentence is one active finding's claim, verbatim, citing
 * its id; each row names the sources, their reliability tier and time,
 * and whether Mantua's inputs already hold it. A sentence that fails the
 * citation check makes the thesis refused, so the section is never
 * shown unchecked. No probability, price or advice is written here.
 */

import { checkSummary } from "../research/summary.ts";

/** One research finding as the thesis shows it. */
export interface EvidenceFinding {
  key: string;
  version: number;
  status: "active" | "retracted";
  claim: string;
  publishedMs: number;
  importance: "high" | "medium" | "low";
  inMantua: string;
  sources: { outlet: string; tier: string; url: string | null; publishedMs: number }[];
}
export interface ExternalEvidence {
  sentences: { text: string; findingIds: string[] }[];
  rows: {
    finding: string;
    claim: string;
    sources: string;
    published: string;
    inMantua: string;
  }[];
  /** Citation-check problems; the thesis is refused when any. */
  problems: string[];
  note: string;
}

export const MAX_EVIDENCE = 6;
const RANK = { high: 0, medium: 1, low: 2 } as const;

/**
 * @param findings the latest version of each finding on the game
 * @returns the section: up to MAX_EVIDENCE active findings, most important then newest first
 */
export function externalEvidence(findings: readonly EvidenceFinding[]): ExternalEvidence {
  const shown = findings
    .filter((f) => f.status === "active")
    .sort((a, b) => RANK[a.importance] - RANK[b.importance] || b.publishedMs - a.publishedMs)
    .slice(0, MAX_EVIDENCE);
  const sentences = shown.map((f) => ({ text: f.claim, findingIds: [f.key] }));
  return {
    sentences,
    rows: shown.map((f) => ({
      finding: `${f.key} v${String(f.version)}`,
      claim: f.claim,
      sources: f.sources
        .map((s) => `${s.outlet} (${s.tier})${s.url ? ` ${s.url}` : ""}`)
        .join("; "),
      published: new Date(f.publishedMs).toISOString(),
      inMantua: f.inMantua,
    })),
    problems: checkSummary(sentences, findings),
    note:
      shown.length === 0
        ? "No external findings for this game."
        : "Reported by the sources named; not part of Mantua's numbers.",
  };
}
