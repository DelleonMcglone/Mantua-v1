/**
 * Task 012 (D-164) — a Polymarket Gamma event as venue contracts.
 *
 * Only the families D-164 scopes in are kept: `moneyline`, `spreads`,
 * `totals`. Each market has two outcome tokens; each token is a contract
 * whose YES is its own outcome label. Home and away come from the event's
 * `teams[].ordering`, never from the order of the title. Gamma returns list
 * fields as JSON strings; a market that is not cleanly two-way is skipped
 * with a reason, never guessed.
 */

import type { ContractStatus, MarketKind, TeamRef, VenueContract } from "../model.ts";
import { apiRulesOf, publishedFeesOf } from "./api-rules.ts";

type Json = Record<string, unknown>;

const FAMILIES: Readonly<Partial<Record<string, MarketKind>>> = {
  moneyline: "moneyline",
  spreads: "spread",
  totals: "total",
};

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const list = (v: unknown): string[] | null => {
  let x: unknown = v;
  if (typeof v === "string") {
    try {
      x = JSON.parse(v);
    } catch {
      return null;
    }
  }
  return Array.isArray(x) && x.every((s): s is string => typeof s === "string") ? x : null;
};
/** "2026-11-22 18:00:00+00" (Gamma) or ISO → unix ms. */
const time = (v: unknown): number | null => {
  const s = str(v);
  if (!s) return null;
  const t = Date.parse(s.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\+00$/, "$1T$2Z"));
  return Number.isNaN(t) ? null : t;
};

function team(e: Json, ordering: "home" | "away"): TeamRef | null {
  const teams = Array.isArray(e["teams"]) ? (e["teams"] as Json[]) : [];
  const t = teams.find((x) => x["ordering"] === ordering);
  const name = str(t?.["name"]);
  const alias = str(t?.["alias"]);
  return name && alias ? { name, alias } : null;
}

function status(m: Json): ContractStatus {
  if (m["closed"] === true) return m["umaResolutionStatus"] === "resolved" ? "settled" : "closed";
  return m["acceptingOrders"] === false ? "paused" : "open";
}

export interface GammaGame {
  eventId: string;
  title: string;
  startsAt: number | null;
  home: TeamRef;
  away: TeamRef;
  contracts: VenueContract[];
  skipped: { marketId: string | null; reason: string }[];
}

/**
 * One Gamma event → its game and contracts.
 * @param e the event object as Gamma returns it
 * @returns the game, or null when the event has no home and away team
 */
export function parseGammaEvent(e: Json): GammaGame | null {
  const eventId = str(e["slug"]);
  const home = team(e, "home");
  const away = team(e, "away");
  if (!eventId || !home || !away) return null;
  const contracts: VenueContract[] = [];
  const skipped: GammaGame["skipped"] = [];
  const raw = Array.isArray(e["markets"]) ? (e["markets"] as Json[]) : [];
  for (const m of raw) {
    const kind = FAMILIES[String(m["sportsMarketType"])];
    if (!kind) continue;
    const marketId = str(m["conditionId"]);
    const outcomes = list(m["outcomes"]);
    const tokens = list(m["clobTokenIds"]);
    const wording = str(m["description"]);
    if (!marketId || !outcomes || !tokens || outcomes.length !== 2 || tokens.length !== 2) {
      skipped.push({ marketId, reason: "not_two_way" });
      continue;
    }
    if (!wording) {
      skipped.push({ marketId, reason: "no_wording" });
      continue;
    }
    outcomes.forEach((label, i) => {
      contracts.push({
        venue: "polymarket",
        eventId,
        marketId,
        contractId: tokens[i] ?? "",
        title: str(m["question"]) ?? eventId,
        marketKind: kind,
        outcomeLabel: label,
        line: num(m["line"]),
        rawWording: wording,
        status: status(m),
        startsAt: time(m["gameStartTime"]) ?? time(e["startTime"]),
        home,
        away,
        tickSize: num(m["orderPriceMinTickSize"]),
        minOrderSize: num(m["orderMinSize"]),
        stats: {
          volume24hUsd: num(m["volume24hr"]),
          volumeTotalUsd: num(m["volume"]),
          openInterest: null,
          tradeCount: null,
          liquidityUsd: num(m["liquidity"]),
        },
        venueUpdatedAt: time(m["updatedAt"]),
        quotedSpread: num(m["spread"]),
        apiRules: apiRulesOf(m),
        publishedFees: publishedFeesOf(m),
      });
    });
  }
  return {
    eventId,
    title: str(e["title"]) ?? eventId,
    startsAt: time(e["startTime"]),
    home,
    away,
    contracts,
    skipped,
  };
}
