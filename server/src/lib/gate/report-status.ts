/**
 * Task 011 — the production and prospective status section of the Stage 1
 * report, read from the read-only production audit: what the slot serves,
 * the live-store checks, every shadow candidate and every prospective
 * line with its status against the power targets. Pure.
 */

import { MODE_OF } from "./exclusions.ts";
import { count, est, link, table } from "./report-format.ts";
import type { Source } from "./report-types.ts";

interface Paired {
  mean: number;
  lo: number;
  hi: number;
  n: number;
}

const paired = (p?: Paired | null) => (p ? `${est(p.mean, p.lo, p.hi, 3)} (${count(p.n)})` : "—");

export interface ProdAudit extends Source {
  readOnly: boolean;
  afterKickoff: number;
  unmappedVersions: string[];
  triggers: { table: string; trigger: string; enabled: string }[];
  outcomes: { n: number; first: string | null };
  runLog: { n: number };
  lifecycle: { events: number; serving: { model: string; version: string } | null };
  shadowRerun: { identical: boolean };
  shadow: {
    candidates: {
      model: string;
      interim: boolean;
      recommend: boolean;
      decisions: {
        decision: string;
        scored: number;
        coverage: number;
        vsProduction?: Paired | null;
        vsMarket?: Paired | null;
      }[];
    }[];
  };
}

export interface Prospective extends Source {
  lines: {
    model: string;
    version: string;
    decision: string;
    scored: number;
    withDecisionMarket: number;
    status: Record<"outcome" | "marketMoreReliable" | "clv", string>;
  }[];
}

export function statusSection(prod: ProdAudit, pros: Prospective): string {
  const s = prod.lifecycle.serving;
  const facts = [
    ["Serving in the slot", s ? `${s.model}@${s.version}` : "market consensus"],
    ["Lifecycle events replayed", count(prod.lifecycle.events)],
    ["Immutability and stamping triggers present", count(prod.triggers.length)],
    ["Live forecasts recorded at or after kickoff", count(prod.afterKickoff)],
    ["Recorded versions not frozen or registered", count(prod.unmappedVersions.length)],
    ["Outcomes recorded", `${count(prod.outcomes.n)} (first ${prod.outcomes.first ?? "—"})`],
    ["Task 010 run-log rows", count(prod.runLog.n)],
    [
      "Shadow evaluation rerun on a second read",
      prod.shadowRerun.identical ? "identical" : "differs",
    ],
  ].map(([k, v]) => [k, v, link(prod)]);
  const cands = prod.shadow.candidates.flatMap((c, i) =>
    c.decisions.map((d) => [
      c.model,
      d.decision,
      count(d.scored),
      count(d.coverage * 100) + "%",
      paired(d.vsProduction),
      paired(d.vsMarket),
      c.interim ? "interim" : c.recommend ? "promotion recommended" : "not recommended",
      link(prod, `shadow.candidates[${String(i)}]`),
    ]),
  );
  const lines = pros.lines.map((l, i) => [
    l.model,
    l.version,
    MODE_OF[l.decision] ?? l.decision,
    count(l.scored),
    count(l.withDecisionMarket),
    l.status.outcome,
    l.status.marketMoreReliable,
    l.status.clv,
    link(pros, `lines[${String(i)}]`),
  ]);
  return [
    "## Production and prospective status",
    table(["Check (production, read-only)", "Result", "Source"], facts),
    "### Shadow candidates\n\nInterim until 849 scored games per decision time and a full season (`docs/shadow-promotion-criteria.md`): not evidence for or against a candidate. Negative means the candidate had the lower log loss. Shadow Elo's market is the reference-book price stored on its ledger checkpoint, not the Task 001 consensus.",
    table(
      [
        "Candidate",
        "Decision",
        "Scored",
        "Coverage",
        "Log loss vs production [95%] (games)",
        "Log loss vs market [95%] (games)",
        "Criteria",
        "Source",
      ],
      cands,
    ),
    "### Prospective record (frozen versions, games after the freeze)",
    table(
      [
        "Model",
        "Version",
        "Decision",
        "Scored",
        "With decision-time market",
        "Outcome tests",
        "Market-more-reliable test",
        "CLV",
        "Source",
      ],
      lines,
    ),
  ].join("\n\n");
}
