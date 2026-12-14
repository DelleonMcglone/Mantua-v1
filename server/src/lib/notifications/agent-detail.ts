/**
 * What an agent actually did, kept with its notification (owner's spec,
 * 2026-12-13, "agent activity transparency"), pure.
 *
 * The record is written from the fill or the activity entry at the moment
 * it is recorded: the exposure before and after, the reasoning stored with
 * the trade, what set it off, what allowed it, whether it was paper or
 * live, and whose price it used. A field nothing recorded is absent, never
 * filled in.
 */
import type { InboxItem } from "./inbox.ts";

export interface AgentDetail {
  /** Every record here is of something that happened. */
  status: "executed";
  action: string;
  previousExposureUsd: number | null;
  currentExposureUsd: number | null;
  /** The reasoning recorded with the action; null when none was. */
  reason: string | null;
  trigger: string | null;
  authorization: string | null;
  executionMode: "Paper trading" | "Live";
  marketSource: string | null;
  /** The transaction, for a live action. */
  reference: string | null;
}

const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, max) : null;
const usd = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null;

/**
 * @param data a notification row's stored data
 * @returns the agent record in it, or null when the row has none
 */
export function agentDetailOf(data: unknown): AgentDetail | null {
  if (typeof data !== "object" || data === null) return null;
  const d = (data as { agentDetail?: unknown }).agentDetail;
  if (typeof d !== "object" || d === null) return null;
  const r = d as Record<string, unknown>;
  const action = str(r["action"], 160);
  if (!action) return null;
  return {
    status: "executed",
    action,
    previousExposureUsd: usd(r["previousExposureUsd"]),
    currentExposureUsd: usd(r["currentExposureUsd"]),
    reason: str(r["reason"], 2000),
    trigger: str(r["trigger"], 160),
    authorization: str(r["authorization"], 160),
    executionMode: r["executionMode"] === "Live" ? "Live" : "Paper trading",
    marketSource: str(r["marketSource"], 40),
    reference: str(r["reference"], 80),
  };
}

const SOURCE_NAMES: Record<string, string> = {
  mantua: "Mantua",
  polymarket: "Polymarket",
  kalshi: "Kalshi",
  sportsbook: "Sportsbook line",
};
const money = (n: number): string => `$${n.toFixed(2)}`;
const cents = (bps: number): string => `${String(Math.round(bps / 100))}¢`;

/** A paper fill as the paper store recorded it. */
export interface PaperFillFacts {
  fillId: string;
  actor: "user" | "agent";
  direction: "buy" | "sell";
  outcomeLabel: string;
  usdc: number;
  fillPriceBps: number;
  marketSource: string | null;
  /** The position's cost basis before and after this fill, USDC. */
  previousExposureUsd: number;
  currentExposureUsd: number;
  thesis: string | null;
  /** True when the fill came from a chat turn, false from the scheduled run. */
  fromChat: boolean;
}

function paperAction(f: PaperFillFacts): string {
  if (f.direction === "buy") {
    return f.previousExposureUsd > 0 ? "Increase position exposure" : "Open a position";
  }
  return f.currentExposureUsd > 0 ? "Reduce position exposure" : "Close the position";
}

/**
 * @param f a recorded paper fill
 * @returns its notification: a paper trade confirmation, or the agent's action with its record
 */
export function paperFillItem(f: PaperFillFacts): InboxItem {
  const side = f.outcomeLabel.trim() || "this side";
  const what =
    f.direction === "buy"
      ? `${money(f.usdc)} simulated position on ${side} was filled at ${cents(f.fillPriceBps)}`
      : `simulated sale on ${side} was filled at ${cents(f.fillPriceBps)} for ${money(f.usdc)}`;
  if (f.actor !== "agent") {
    return {
      tag: `paper-fill:${f.fillId}`,
      topic: "trades",
      mode: "paper",
      tone: "success",
      title: "Paper trade filled",
      body: `Your ${what}.`,
      url: "/?open=profile",
    };
  }
  const detail: AgentDetail = {
    status: "executed",
    action: paperAction(f),
    previousExposureUsd: usd(f.previousExposureUsd),
    currentExposureUsd: usd(f.currentExposureUsd),
    reason: str(f.thesis, 2000),
    trigger: f.fromChat ? "A conversation with your agent" : "Scheduled agent run",
    authorization: "Your paper trading policy",
    executionMode: "Paper trading",
    marketSource: f.marketSource ? (SOURCE_NAMES[f.marketSource] ?? null) : null,
    reference: null,
  };
  const title =
    f.direction === "buy"
      ? f.previousExposureUsd > 0
        ? "Agent increased your position"
        : "Agent opened a position"
      : f.currentExposureUsd > 0
        ? "Agent reduced your position"
        : "Agent closed your position";
  return {
    tag: `paper-fill:${f.fillId}`,
    topic: "agent",
    mode: "paper",
    tone: "info",
    title,
    body:
      `Exposure on ${side} went from ${money(f.previousExposureUsd)} to ` +
      `${money(f.currentExposureUsd)}. The ${what}.`,
    url: "/?open=profile",
    data: { agentDetail: detail },
  };
}

/** A paper position as the paper store settled it. */
export interface PaperSettlementFacts {
  positionId: string;
  outcomeLabel: string;
  /** null when the game was voided and the stake priced at the void rule. */
  won: boolean | null;
  settlementUsd: number;
  settledAtMs: number;
}

/**
 * @param s a settled paper position
 * @returns its settlement notification
 */
export function paperSettlementItem(s: PaperSettlementFacts): InboxItem {
  const side = s.outcomeLabel.trim() || "your side";
  const proceeds = `${money(s.settlementUsd)} of simulated proceeds`;
  return {
    // A reopened position can settle again, so the time is part of the key.
    tag: `paper-settled:${s.positionId}:${String(s.settledAtMs)}`,
    topic: "settlement",
    mode: "paper",
    tone: s.won === true ? "success" : "info",
    title: s.won === null ? "Market voided" : "Market settled",
    body:
      s.won === true
        ? `Your position on ${side} won. ${proceeds} went back to your paper cash.`
        : s.won === false
          ? `Your position on ${side} lost. Nothing was paid out.`
          : `The game did not produce a result. ${proceeds} went back to your paper cash.`,
    url: "/?open=profile",
  };
}

/** A completed live agent action as the activity spine holds it. */
export interface LiveAgentFacts {
  kind: string;
  summary: string;
  txHash: string | null;
}

/**
 * @param row a completed activity entry whose actor is the agent
 * @returns the record kept with its notification; only what the entry holds
 */
export function liveAgentDetail(row: LiveAgentFacts): AgentDetail {
  const hedge = row.kind === "hedge";
  return {
    status: "executed",
    action: row.summary.slice(0, 160),
    previousExposureUsd: null,
    currentExposureUsd: null,
    reason: null,
    trigger: hedge ? "A hedge strategy you armed" : null,
    authorization: hedge ? "The strategy you armed" : null,
    executionMode: "Live",
    marketSource: "Mantua",
    reference: row.txHash,
  };
}
