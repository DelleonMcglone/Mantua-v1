/**
 * Task 028 — the trade preview's shape. A preview is a frozen snapshot of
 * what the source modules said about one proposed trade at one moment:
 * nine sections in a fixed order, each number carrying the path of the
 * source field it was read from. The preview computes no number itself.
 * It is a required input for any paper order (Task 027) and, in Stage 3,
 * any live one. There is no live option in it.
 */

import type { SourceSnapshot } from "./sources.ts";

export interface PreviewInput {
  contractId: string;
  /** Buying the contract's outcome token (a NO is the market's other token). */
  side: "yes";
  /** A paper account (live trading is not available). */
  accountId: string;
  kind: "market" | "limit";
  /** For a limit order; the previewed worst price for the size when none is given. */
  limitPrice: number | null;
  /** Contracts; Task 018's recommendation when none is given. */
  size: number | null;
}

export type Unit =
  | "usd"
  | "probability"
  | "price"
  | "contracts"
  | "usd_per_contract"
  | "share"
  | "count";

/** One number: its value, how to read it, and the source field it came from. */
export interface Num {
  key: string;
  label: string;
  value: number | null;
  unit: Unit;
  /** The task and module that produced it, and the path of the field in the snapshot. */
  source: { task: string; path: string };
  /** What the number includes, where that matters (costs, EV). */
  includes?: string;
}

export const SECTION_IDS = [
  "what",
  "call",
  "price",
  "size",
  "money",
  "ev",
  "costs",
  "risks",
  "portfolio",
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export interface Section {
  id: SectionId;
  title: string;
  numbers: Num[];
  /** Plain statements from the sources. */
  notes: string[];
  /** Things to look at before confirming; each has words, never only a colour. */
  warnings: string[];
}

export interface Preview {
  id: string;
  createdAt: number;
  expiresAt: number;
  settingsVersion: number;
  input: PreviewInput & { size: number; limitPrice: number | null };
  /** Shown above everything when the call is not Actionable. */
  callNotice: string | null;
  call: string;
  sections: Section[];
  /** Why an order from this preview would be blocked (Tasks 024, 026, 027); empty when it would not. */
  blocked: string[];
  /** Trading against a Pass needs the user's recorded acknowledgement. */
  needsPassAcknowledgement: boolean;
  /** What the confirmation step restates. */
  confirm: {
    side: string;
    size: number;
    limitPrice: number | null;
    totalCostUsd: number | null;
    maxLossUsd: number | null;
  };
  /** The ids and versions every number was read from. */
  sourceIds: SourceSnapshot["ids"];
  refreshedFrom: string | null;
  changes: {
    key: string;
    label: string;
    before: number | string | null;
    after: number | string | null;
  }[];
  live: false;
}
