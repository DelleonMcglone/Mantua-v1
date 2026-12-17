/**
 * Track A3 — the settlement terms in force, written down as data, and a
 * hash of each rule set that every market records when it is created
 * (`market_rule_snapshots`, migration 0080).
 *
 * Why: the terms a market settles on live in TypeScript. Before this, a
 * code change silently changed the terms of markets already trading. Now:
 *
 *  1. Each rule set below states its terms in words, with a version.
 *  2. `rulebook.test.ts` pins a digest of the code that applies each rule
 *     set (`code`). Changing that code fails the test until the author
 *     either confirms the terms are unchanged (updates `codeDigest` only)
 *     or changes the terms (edits them and bumps `version`).
 *  3. The hash covers the terms and version, not the digest, so only a real
 *     change of terms changes it. A market whose recorded hash no longer
 *     matches its rule set is held for a person, never settled under terms
 *     it did not open with (`checkRuleSnapshot`, used by the executor).
 *
 * Markets created before migration 0080 have no snapshot; they settle as
 * before and are counted as `legacy` in the pass summary.
 */
import { createHash } from "node:crypto";

export interface RuleTerms {
  /** What the settled result is. */
  result: string;
  /** A level result. */
  level: string;
  /** Overtime, extra time, shootouts and other non-regular endings. */
  nonRegularEnding: string;
  postponed: string;
  cancelled: string;
  /** What the outcome is read from. */
  source: string;
}

export interface RuleSet {
  id: RuleSetId;
  version: number;
  terms: RuleTerms;
  /** The code that applies these terms: a whole file, or named functions. */
  code: readonly { file: string; symbols?: readonly string[] }[];
  /** sha256 of that code, pinned by rulebook.test.ts. Not part of the hash. */
  codeDigest: string;
}

export type RuleSetId = "nfl-moneyline" | "schedule-played-to-winner" | "schedule-soccer-90";

export const RULE_SETS: Readonly<Record<RuleSetId, RuleSet>> = {
  "nfl-moneyline": {
    id: "nfl-moneyline",
    version: 2,
    terms: {
      result: "Final score including overtime; YES pays on its own team winning.",
      level:
        "A tie voids both markets, once the second source confirms the same tied final and the dispute window has passed.",
      nonRegularEnding: "Overtime counts.",
      postponed:
        "Void when a fresh feed read and the second source both report postponed, after the dispute window; an operator can hold it.",
      cancelled:
        "Void when a fresh feed read and the second source both report it, after the dispute window; an operator can hold it.",
      source:
        "The NFL provider chain (Sportradar, else ESPN); single source, recorded as an exemption.",
    },
    code: [
      { file: "server/src/lib/sports/ingest.ts", symbols: ["decideSettlement"] },
      { file: "server/src/lib/sports/provider.ts", symbols: ["isVoidStatus", "isSettleable"] },
    ],
    codeDigest: "a4f851989e283a59d461cb99a34dfead988960d31f3dd51823caebadb5b2967f",
  },
  "schedule-played-to-winner": {
    id: "schedule-played-to-winner",
    version: 2,
    terms: {
      result: "Final score including overtime, extra innings and any shootout.",
      level: "Not a result: waits for a person, never voids.",
      nonRegularEnding:
        "Overtime, shootout or extra periods count; any other ending waits for a person.",
      postponed:
        "Void when a fresh feed read and the stored game both say postponed, after the dispute window; an operator can hold it.",
      cancelled:
        "Void when a fresh feed read and the stored game both say cancelled, after the dispute window; an operator can hold it.",
      source: "The stored schedule game from ESPN; single source, recorded as an exemption.",
    },
    code: [{ file: "server/src/lib/schedule/market-settle.ts" }],
    codeDigest: "6433e36fb507e796fbe011c1ddde245540af082a72bfd142e2459fd3b255621b",
  },
  "schedule-soccer-90": {
    id: "schedule-soccer-90",
    version: 2,
    terms: {
      result:
        "90 minutes plus stoppage time; three markets (home, draw, away), YES pays on its own outcome.",
      level: "The Draw market pays; home and away settle NO.",
      nonRegularEnding: "Any ending other than regular time waits for a person.",
      postponed:
        "Void when a fresh feed read and the stored game both say postponed, after the dispute window; an operator can hold it.",
      cancelled:
        "Void when a fresh feed read and the stored game both say cancelled, after the dispute window; an operator can hold it.",
      source: "The stored schedule game from ESPN; single source, recorded as an exemption.",
    },
    code: [{ file: "server/src/lib/schedule/market-settle.ts" }],
    codeDigest: "6433e36fb507e796fbe011c1ddde245540af082a72bfd142e2459fd3b255621b",
  },
};

/** Which rule set a new market opens under. */
export function ruleSetForSport(sportId: string | null): RuleSetId {
  if (sportId === null) return "nfl-moneyline";
  return sportId === "soccer" ? "schedule-soccer-90" : "schedule-played-to-winner";
}

/** JSON with sorted keys, so the hash does not depend on key order. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/** The hashed part of a rule set: id, version and terms. */
export function hashedTerms(rs: RuleSet): { id: string; version: number; terms: RuleTerms } {
  return { id: rs.id, version: rs.version, terms: rs.terms };
}

export function ruleHash(rs: RuleSet): string {
  return createHash("sha256")
    .update(canonical(hashedTerms(rs)))
    .digest("hex");
}

export interface RuleSnapshot {
  marketId: string;
  ruleSetId: string;
  ruleVersion: number;
  ruleHash: string;
}

export type RuleCheck = { ok: true; legacy: boolean } | { ok: false; reason: string };

/** May this market settle under the rules in force now? */
export function checkRuleSnapshot(snapshot: RuleSnapshot | null): RuleCheck {
  if (snapshot === null) return { ok: true, legacy: true };
  const current = (RULE_SETS as Record<string, RuleSet | undefined>)[snapshot.ruleSetId];
  if (!current) {
    return { ok: false, reason: `rule set ${snapshot.ruleSetId} no longer exists; needs review` };
  }
  if (ruleHash(current) !== snapshot.ruleHash) {
    return {
      ok: false,
      reason:
        `market opened under ${snapshot.ruleSetId} v${String(snapshot.ruleVersion)}, ` +
        `rules now v${String(current.version)}: terms changed since open, needs review`,
    };
  }
  return { ok: true, legacy: false };
}
