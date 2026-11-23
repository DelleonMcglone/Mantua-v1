/**
 * Task 021 — what an investment thesis is built from and what it holds.
 * The input is Task 020's assessment and facts plus a few more fields of
 * the same sources (`Detail`). The thesis is structured rows first and
 * prose second; every sentence names the fields it states. It explains
 * the call. It never tells the reader to trade.
 */

import type { Assessment, Call, Facts } from "../trade-quality/types.ts";
import type { EvidenceFinding, ExternalEvidence } from "./build-external.ts";

/** One factor of Task 009's gap attribution, in log-odds as that task reports it. */
export interface FactorPart {
  factor: string;
  model: number;
  market: number;
  diff: number;
}
/** What Task 009 says about the signal's disagreement with the market. */
export interface ExplanationPart {
  model: string;
  /** Model − market, in probability points (Task 009's comparison row). */
  gapPoints: number | null;
  category: string | null;
  /** Largest absolute difference first. */
  factors: FactorPart[];
  /** The out-of-sample record of this disagreement type. */
  record: { n: number; judgement: string } | null;
  /** Net market move after the model's inputs were read, in log-odds; null when no flag is raised. */
  marketMove: number | null;
}
/** One standard scenario's result (Task 019). */
export interface ScenarioPart {
  id: string;
  kind: string;
  label: string;
  netEvPerContract: number | null;
  /** For contract outcomes (tie, void, postponed): the position's result and the rule applied. */
  pnlUsd: number | null;
  rule: string | null;
}
/** Fields of the assessment's sources that Task 020's facts do not carry. */
export interface Detail {
  /** The contract's outcome label (Task 013 spec identity). */
  label: string;
  /** The segment the signal is approved for (Task 011). */
  segment: string | null;
  /** Payout probability with its 95% interval and what drives it (Tasks 013–015). */
  payout: {
    probability: number;
    low: number;
    high: number;
    driver: string | null;
    narrowing: string | null;
  } | null;
  /** Every cost per contract at the proposed size (Task 016): what the edge must clear. */
  hurdlePerContract: number | null;
  /** Task 017's conservative capacity, in contracts. */
  conservativeCapacity: number | null;
  scenarios: ScenarioPart[];
  skipped: { id: string; reason: string }[];
  explanation: ExplanationPart | null;
}
export interface ThesisInput {
  assessment: Assessment;
  facts: Facts;
  detail: Detail;
  /** Task 030 research findings on the game; none when omitted. */
  findings?: EvidenceFinding[];
}

export const SECTION_IDS = [
  "headline",
  "view",
  "why_differs",
  "evidence",
  "market_case",
  "execution",
  "risks",
  "catalysts",
  "plan",
  "monitoring",
] as const;
export type SectionId = (typeof SECTION_IDS)[number];
export const SECTION_TITLES: Readonly<Record<SectionId, string>> = {
  headline: "Headline",
  view: "The view",
  why_differs: "Why Mantua differs",
  evidence: "Evidence quality",
  market_case: "The market's case",
  execution: "Execution",
  risks: "Risks and invalidation",
  catalysts: "Catalysts and timing",
  plan: "Plan",
  monitoring: "Monitoring checklist",
};
/** One structured field of a section: its value, the field path it was read from and the task that produced it. */
export interface Row {
  label: string;
  value: string | number | boolean | null;
  field: string;
  source: string;
}
/** One sentence of the prose and the field paths it states. */
export interface Sentence {
  section: SectionId;
  text: string;
  fields: string[];
}
/** One thing to watch before kickoff. */
export interface Watch {
  watch: string;
  threshold: string;
  source: string;
  field: string;
}
export interface Checks {
  /** Sentences with no field, or with a number no mapped field holds. */
  unfaithful: string[];
  balance: { marketWords: number; mantuaWords: number; ok: boolean };
  /** Banned words or instructions found in the prose. */
  banned: string[];
  ok: boolean;
}
export interface Thesis {
  schema: "thesis/1";
  /** Who wrote the prose: the versioned template. No language model is used. */
  writer: "template/1";
  contractId: string;
  side: "yes" | "no";
  gameId: string;
  asOf: number;
  kickoffMs: number;
  call: Exclude<Call, "Pass">;
  rulesVersion: number;
  sections: Record<SectionId, Row[]>;
  sentences: Sentence[];
  prose: string;
  monitoring: Watch[];
  words: number;
  checks: Checks;
  /** Task 030: findings with attribution, apart from Mantua's numbers. */
  externalEvidence: ExternalEvidence;
  sources: Record<string, string | number | null>;
  note: string;
}

export const THESIS_NOTE =
  "An explanation, not an instruction: you decide. Built only from Mantua's own data.";
