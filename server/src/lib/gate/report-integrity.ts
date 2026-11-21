/**
 * Task 011 — the integrity section of the Stage 1 report: registry scan,
 * vault log, pre-registration timing, the BH recomputation, frozen hashes,
 * the vault reproduction, future-data invariance and every exclusion,
 * each with its source audit file. Pure.
 */

import type { Exclusion } from "./exclusions.ts";
import { count, link, table } from "./report-format.ts";
import type { Source } from "./report-types.ts";
import type { ReproductionSummary } from "./reproduction-summary.ts";

export interface GateAudits {
  static: Source & {
    registry: { runs: number; vaultSeasonUses: unknown[] };
    vault: { pass: boolean; evaluations: number; reproductions: number };
    prereg: { plan: string; runs: number; pass: boolean }[];
    fdr: Record<
      string,
      {
        verdictFamily: { size: number; maxDiff: number };
        segmentFamily: { size: number; maxDiff: number };
        pass: boolean;
      }
    >;
    frozenHashes: Record<string, { same: boolean }>;
  };
  lookahead: Source & {
    pairs: number;
    checks: number;
    failures: number;
    synthesis: { n: number; pass: number };
  };
  reproduction: Source & ReproductionSummary;
}

function reproText(r: ReproductionSummary): string {
  if (!r.differences) return "identical";
  return `not identical, fails the 1e−12 rule for ${r.notReproduced.join(", ")}: ${count(r.differences)} differing fields, of which ${count(r.qOnly)} are q-values of otherwise identical models moved by BH re-ranking; verdicts and segment readings changed: ${count(r.verdictChanged)}`;
}

export function integritySection(a: GateAudits, excl: readonly Exclusion[]): string {
  const st = a.static;
  const fdr = Object.entries(st.fdr).map(([run, f]) => [
    `BH recomputed, ${run}`,
    `${f.pass ? "pass" : "FAIL"}: verdict family ${count(f.verdictFamily.size)}, segment family ${count(f.segmentFamily.size)}, largest Δq ${f.verdictFamily.maxDiff.toExponential(1)}`,
    link(st, `fdr.${run}`),
  ]);
  const rows = [
    [
      "Vault seasons used outside the vault runs",
      `${count(st.registry.vaultSeasonUses.length)} in ${count(st.registry.runs)} run configs`,
      link(st, "registry"),
    ],
    [
      "Vault access log",
      `${st.vault.pass ? "pass" : "FAIL"}: ${count(st.vault.evaluations)} evaluation, ${count(st.vault.reproductions)} reproduction`,
      link(st, "vault"),
    ],
    ...st.prereg.map((p, i) => [
      `Pre-registration: ${p.plan}`,
      `${p.pass ? "pass" : "FAIL"} (${count(p.runs)} run(s) after the commit)`,
      link(st, `prereg[${String(i)}]`),
    ]),
    ...fdr,
    [
      "Frozen code hashes unchanged",
      Object.values(st.frozenHashes).every((h) => h.same) ? "yes" : "NO",
      link(st, "frozenHashes"),
    ],
    ["Vault reproduction", reproText(a.reproduction), link(a.reproduction)],
    [
      "Future-data invariance",
      `${count(a.lookahead.failures)} changed forecasts in ${count(a.lookahead.checks)} checks over ${count(a.lookahead.pairs)} pairs`,
      link(a.lookahead, "pairs"),
    ],
    [
      "Synthesis truncation cases",
      `${count(a.lookahead.synthesis.pass)} of ${count(a.lookahead.synthesis.n)} unchanged`,
      link(a.lookahead, "synthesis"),
    ],
  ];
  return [
    "## Integrity audit",
    table(["Check", "Result", "Source"], rows),
    "### Excluded from the gate's claims",
    table(
      ["Model", "Decision", "Why", "Source"],
      excl.map((e) => [e.model, e.mode, e.reason, link(a.lookahead, "pairs")]),
    ),
  ].join("\n\n");
}
