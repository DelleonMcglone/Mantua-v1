/**
 * Task 031 — what the event monitor reads and produces. A `Signal` is one
 * detection from one stream (a research finding, an official status
 * change, a market change). Signals about the same underlying thing are
 * merged into one `MonitoredEvent`, which links every source, carries a
 * type, a severity, its times and the market's reaction, and is routed to
 * what it affects. Nothing here changes a model input or touches an order.
 */

export const STREAMS = ["news", "status", "market"] as const;
export type Stream = (typeof STREAMS)[number];

export const EVENT_TYPES = [
  "injury_status",
  "lineup",
  "market_move",
  "unexplained_move",
  "venue_issue",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export type Severity = "high" | "medium" | "low";

export interface Entities {
  gameIds: string[];
  teamKeys: string[];
  playerIds: string[];
  contractIds: string[];
}

export interface Signal {
  stream: Stream;
  type: EventType;
  /** Where it came from: a finding key and version, a report row, a contract's book. */
  source: { kind: string; id: string; tier: string | null; url: string | null };
  entities: Entities;
  /** For status signals: the status class (status vocabulary of Task 030). */
  statusClass: string | null;
  /** The player's position, when known. */
  position: string | null;
  /** When it happened (the move, the report). */
  eventMs: number;
  /** When it became public (the source's publication time). */
  publishedMs: number;
  /** When the monitor saw it. */
  detectedMs: number;
  /** Market signals: signed change in probability points, and what changed. */
  magnitude: number | null;
  measure: "price" | "spread" | "depth" | "volume" | null;
  venue: string | null;
  detail: string;
}

export interface Reaction {
  /** Price change of the game's home-win contract since the event, probability points. */
  movePoints: number | null;
  judgement: "moved" | "no_move" | "no_market_data";
}

export interface MonitoredEvent {
  /** Stable id of the underlying event. */
  id: string;
  type: EventType;
  severity: Severity;
  /** Which severity rule set it, e.g. "S-1 quarterback status". */
  severityRule: string;
  entities: Entities;
  eventMs: number;
  publishedMs: number;
  detectedMs: number;
  signals: Signal[];
  reaction: Reaction;
  summary: string;
}

export const ACTION_KINDS = [
  "reassess_call",
  "fire_wait",
  "invalidate_preview",
  "check_thesis",
  "position_alert",
  "timing_flag",
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export interface RouteAction {
  kind: ActionKind;
  eventId: string;
  gameId: string;
  /** The contract, preview id or thesis contract it applies to. */
  target: string;
  side: "yes" | "no" | null;
  detail: string;
}
