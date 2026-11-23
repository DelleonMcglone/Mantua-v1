/**
 * Task 033 — the connected flow page: its path, how a link names a
 * decision or a game to open, the shapes the decisions API returns and
 * the steps in words. Pure.
 */

export const FLOW_PATH = "/ops/flow";
export const isFlowPath = (pathname: string): boolean => pathname.replace(/\/+$/, "") === FLOW_PATH;

export const RUNNABLE = [
  "findings",
  "comparison",
  "call",
  "thesis",
  "scenarios",
  "size",
  "preview",
] as const;
export type Runnable = (typeof RUNNABLE)[number];

export const STEP_LABEL: Record<string, string> = {
  opened: "Opened",
  findings: "Research findings",
  comparison: "Mantua vs market",
  call: "Mantua's call",
  thesis: "Thesis",
  scenarios: "Scenarios",
  size: "Size",
  preview: "Trade preview",
  paper_order: "Paper order",
  chat: "Chat",
  event: "Event",
  settled: "Settled",
  review: "Review",
};

export type Origin = "slate" | "opportunity" | "alert" | "watchlist" | "chat" | "position";

/** What a link asks the page to open: a decision by id, or a game (and contract) from somewhere. */
export type Target =
  | { kind: "decision"; id: string }
  | {
      kind: "game";
      gameId: string;
      contractId: string | null;
      side: "yes" | "no" | null;
      origin: Origin;
    }
  | null;

const ORIGINS: readonly Origin[] = [
  "slate",
  "opportunity",
  "alert",
  "watchlist",
  "chat",
  "position",
];

/** @returns what the page's query string asks it to open */
export function targetOf(search: string): Target {
  const q = new URLSearchParams(search);
  const d = q.get("d");
  if (d) return { kind: "decision", id: d };
  const gameId = q.get("game");
  if (!gameId) return null;
  // not "side": the app's launch links already use and strip that parameter
  const side = q.get("contractSide");
  const origin = q.get("origin") as Origin | null;
  return {
    kind: "game",
    gameId,
    contractId: q.get("contract"),
    side: side === "yes" || side === "no" ? side : null,
    origin: origin && ORIGINS.includes(origin) ? origin : "slate",
  };
}

/** @returns the decision a link inside the page points at, or null for any other link */
export const decisionInLink = (href: string): string | null =>
  href.startsWith(`${FLOW_PATH}?`) ? new URLSearchParams(href.split("?")[1]).get("d") : null;

/** @returns the preview a link inside the page points at, or null */
export const previewInLink = (href: string): string | null =>
  href.startsWith("/ops/preview?") ? new URLSearchParams(href.split("?")[1]).get("id") : null;

export interface TimelineStep {
  at: string;
  kind: string;
  actor: "user" | "mantua" | "chat";
  source: string;
  ref: Record<string, unknown>;
  summary: string;
  durationMs: number | null;
}
export interface DecisionView {
  decision: {
    id: string;
    gameId: string;
    contractId: string | null;
    side: "yes" | "no" | null;
    origin: string;
    conversationId: string | null;
  };
  status: "open" | "settled";
  contractId: string | null;
  timeline: TimelineStep[];
  latest: Record<string, string>;
  next: string | null;
  previews: {
    id: string;
    expiresAt: string;
    expired: boolean;
    decision: string | null;
    call: string;
  }[];
  orders: Record<string, unknown>[];
  positions: Record<string, unknown>[];
  account: "paper";
}
export interface ListItem {
  id: string;
  gameId: string;
  contractId: string | null;
  createdAt: string;
  status: "open" | "settled";
  next: string | null;
  last: string | null;
}

export interface Watched {
  gameId: string;
  contractId: string | null;
  since: number;
  call: string | null;
  events: { id: string; type: string; severity: string; summary: string }[];
}
export interface SlateRow {
  gameId: string;
  contractId: string;
  side: "yes" | "no";
  call: string;
  summary: string;
}

/** @returns who took a step, in words */
export const actorLabel = (a: TimelineStep["actor"]): string =>
  a === "chat" ? "in chat" : a === "mantua" ? "by Mantua" : "by you";
