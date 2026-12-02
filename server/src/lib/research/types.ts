/**
 * Task 030 — what research agents read and what they produce.
 *
 * A `SourceRecord` is one item from an approved source (a news item, an
 * injury entry, a transaction), reduced to its structured fields and a
 * short text. A `Finding` is one claim about a game, team or player,
 * linked to canonical ids and to the records that support it. Findings
 * are the source of truth: summaries and thesis evidence cite them.
 * Nothing here is a probability; findings never feed model inputs.
 */

export const FINDING_TYPES = [
  "injury_status",
  "lineup",
  "coaching",
  "suspension",
  "travel",
  "other",
] as const;
export type FindingType = (typeof FINDING_TYPES)[number];

export const TIERS = ["official", "established", "other"] as const;
export type Tier = (typeof TIERS)[number];

/** Words an excerpt may hold, kept well under 25. */
export const MAX_EXCERPT_WORDS = 20;

/** Ids a source puts on a record, before they are linked to Mantua's. */
export interface RecordHints {
  espnAthleteIds: string[];
  sportradarPlayerIds: string[];
  gsisIds: string[];
  /** Team abbreviations as the source writes them (nflverse style after mapping). */
  teams: string[];
  /** Player names the source names, used only when no id links. */
  names: string[];
  /** Positions the source gives, by player name. */
  positions: Record<string, string>;
}

export interface SourceRecord {
  /** `${sourceId}:${key}`; stable across fetches of the same item. */
  id: string;
  sourceId: string;
  feed: string;
  url: string | null;
  outlet: string;
  tier: Tier;
  /** When the source published or last changed the item, unix ms. */
  publishedMs: number;
  retrievedMs: number;
  /** The source's own version stamp; a change makes a new finding version. */
  revision: string;
  /** Short, sanitized text for the agent to read; never a full article. */
  text: string;
  /** Status the source states, when it states one (Out, Questionable, IR…). */
  status: string | null;
  hints: RecordHints;
  /** Behind a paywall: only the headline is readable. */
  paywalled: boolean;
}

/** One record a finding rests on, as stored and shown. */
export interface FindingSource {
  recordId: string;
  sourceId: string;
  url: string | null;
  outlet: string;
  tier: Tier;
  publishedMs: number;
  /** Verbatim from the record, at most MAX_EXCERPT_WORDS words. */
  excerpt: string;
}

export interface Entities {
  gameIds: string[];
  /** Mantua team keys, `nfl:KC`. */
  teamKeys: string[];
  /** GSIS ids (Task 004). */
  playerIds: string[];
}

export interface InMantua {
  reflected: "yes" | "no" | "not_applicable" | "unknown";
  /** Where Mantua holds it, or why it could not be checked. */
  detail: string;
}

export interface Priced {
  judgement: "moved" | "no_move" | "no_market_data";
  /** Price change of the linked contract since publication, probability points; null without data. */
  movePoints: number | null;
  venue: string | null;
  fromMs: number | null;
  toMs: number | null;
  threshold: number;
}

export interface Finding {
  /** Stable id of the finding across versions. */
  key: string;
  version: number;
  status: "active" | "retracted";
  claim: string;
  type: FindingType;
  entities: Entities;
  /** Earliest publication among its sources. */
  publishedMs: number;
  retrievedMs: number;
  sources: FindingSource[];
  /** Normalized status class the claim states, for conflicts and checks. */
  statusClass: string | null;
  inMantua: InMantua;
  priced: Priced;
}

export interface Budget {
  toolCalls: number;
  tokens: number;
  wallMs: number;
}

export interface Scope {
  kind: "game" | "slate";
  /** Canonical game ids in scope (one for a game). */
  gameIds: string[];
  asOfMs: number;
}
