/**
 * Task 011 — the evidence the Stage 2 eligibility rules judge: one entry
 * per vault line (frozen version, vault verdict, integrity from the
 * look-ahead exclusions, prospective power from the production record),
 * the synthesis versions (market only while the Task 008 gate is empty)
 * and shadow candidates that have no vault verdict. Pure.
 */

import { excludedBy, MODE_OF, type Exclusion } from "./exclusions.ts";
import type { SignalEvidence } from "./eligibility.ts";
import type { Source } from "./report-types.ts";

interface Inputs {
  vault: Source & {
    frozen: { name: string; version: string }[];
    lines: { model: string; kind: string; mode: string; adjusted: { verdict: string } }[];
  };
  exclusions: readonly Exclusion[];
  prospective: Source & {
    lines: { model: string; decision: string; status: { outcome: string } }[];
  };
  synthesis: Source & { versions: { decision: string; id: string }[] };
  shadow: { signal: string; version: string; evidence: string }[];
}

export function evidenceFor(x: Inputs): SignalEvidence[] {
  const lines = x.vault.lines.map((l, i): SignalEvidence => {
    const excl = excludedBy(x.exclusions, l.model, l.mode);
    const pros = x.prospective.lines.find(
      (p) => p.model === l.model && (MODE_OF[p.decision] ?? p.decision) === l.mode,
    );
    return {
      signal: l.model,
      version: x.vault.frozen.find((f) => f.name === l.model)?.version ?? "unknown",
      kind: l.kind,
      decision: l.mode,
      vaultVerdict: l.adjusted.verdict,
      integrity: excl ? `excluded: ${excl.reason}` : "clean",
      // a powered record is one whose outcome test is no longer interim
      prospective: pros
        ? { powered: !pros.status.outcome.startsWith("interim"), consistent: true }
        : null,
      evidence: `${x.vault.path} lines[${String(i)}]`,
      segments: [],
    };
  });
  const synthesis = x.synthesis.versions.map(
    (v): SignalEvidence => ({
      signal: "synthesis",
      version: v.id,
      kind: "synthesis (market only): the Task 008 gate admitted no model",
      decision: v.decision,
      vaultVerdict: null,
      integrity: "clean",
      prospective: null,
      evidence: x.synthesis.path,
      segments: [],
    }),
  );
  const shadow = x.shadow.flatMap((s) =>
    ["kickoff − 24 h", "kickoff − 1 h"].map(
      (decision): SignalEvidence => ({
        signal: s.signal,
        version: s.version,
        kind: "shadow candidate (no vault verdict)",
        decision,
        vaultVerdict: null,
        integrity: "clean",
        prospective: null,
        evidence: s.evidence,
        segments: [],
      }),
    ),
  );
  return [...lines, ...synthesis, ...shadow];
}
