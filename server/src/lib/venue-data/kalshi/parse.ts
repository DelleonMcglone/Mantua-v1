/**
 * Venue-gap recorder — Kalshi's wire format into the venue model. Pure.
 *
 * Field names and formats are from Kalshi's API reference (OpenAPI 3.39.0,
 * read 2026-12-07: `GET /markets`, `GET /markets/{ticker}/orderbook`).
 * The fixtures in the tests are written from that reference, not from a
 * live response: nothing was read from Kalshi's API for this code. The
 * first authorized run must be checked against them (`docs/venues/venue-gap-recorder.md`).
 *
 * - **Moneyline only.** `KXNFLGAME` lists one binary market per team; its
 *   YES pays when that team wins (a tie pays $0.50 on each). The event
 *   ticker carries the Eastern date and the teams, away then home
 *   (`KXNFLGAME-26NOV08TBCHI`); each market's ticker ends with its team.
 * - **No kickoff on Kalshi.** Neither the market nor the event carries a
 *   start time, so the game is found on Mantua's schedule by both teams
 *   and the Eastern date, and `startsAt` is the schedule's kickoff. A game
 *   not on the schedule is left out.
 * - **The book.** `orderbook_fp.yes_dollars` and `.no_dollars` are bids
 *   only, `[price, count]` strings, ascending. A YES ask is a NO bid seen
 *   from the other side: a NO bid at q is a YES ask at 1 − q, same count.
 *   The REST book has no time and no hash: `venueTs` is the time of our
 *   read, and the hash is computed from the levels, so a changed book is
 *   seen as changed.
 */

import { createHash } from "node:crypto";
import type { MatchGame } from "../../odds/game-match.ts";
import { TEAM_NAME_KEYS, teamKeyFromAbbreviation } from "../../odds/team-map.ts";
import { parseEventTicker } from "../../sports/kalshi.ts";
import { easternDate } from "../../sports/kickoff-context.ts";
import { canonicalAbbr } from "../../sports/prediction-markets.ts";
import { makeBook } from "../book.ts";
import type {
  ApiRules,
  BookLevel,
  BookSnapshot,
  ContractStatus,
  SettlementResult,
  VenueContract,
} from "../model.ts";
import { level } from "../units.ts";

export const GAME_SERIES = "KXNFLGAME";

type Json = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => {
  const s = str(v);
  if (s === null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const ms = (v: unknown): number | null => {
  const s = str(v);
  const t = s === null ? NaN : Date.parse(s);
  return Number.isFinite(t) ? t : null;
};

/**
 * Kalshi's market status in the model's four.
 * @param s Kalshi's `status`
 * @returns open for `active`; paused before opening or while inactive;
 *   closed once trading stops or a result is determined but not final;
 *   settled when `finalized`
 */
export function statusOf(s: string | null): ContractStatus {
  switch (s) {
    case "active":
      return "open";
    case "finalized":
      return "settled";
    case "closed":
    case "determined":
    case "disputed":
    case "amended":
      return "closed";
    default:
      return "paused";
  }
}

/**
 * The YES side's settlement, once Kalshi has determined it.
 * @param m the market
 * @returns yes ($1), no ($0), half ($0.50, a tie), or null before a value is set
 */
export function resultOf(m: Json): SettlementResult | null {
  const v = num(m["settlement_value_dollars"]);
  if (v === null) return null;
  if (v === 1) return "yes";
  if (v === 0) return "no";
  if (v === 0.5) return "half";
  return null;
}

/** "CHI" → "Chicago Bears": the current franchise name `teamKeyFromName` reads back. */
function fullName(abbr: string): string | null {
  const key = teamKeyFromAbbreviation(canonicalAbbr(abbr));
  for (const [name, a] of Object.entries(TEAM_NAME_KEYS)) {
    if (teamKeyFromAbbreviation(a) === key) {
      return name.replace(/\b[a-z]/g, (c) => c.toUpperCase());
    }
  }
  return null;
}

function tickOf(m: Json): number | null {
  const ranges = Array.isArray(m["price_ranges"]) ? (m["price_ranges"] as Json[]) : [];
  const steps = new Set(ranges.map((r) => num(r["step"])).filter((x) => x !== null && x > 0));
  return steps.size === 1 ? ([...steps][0] ?? null) : null;
}

function apiRulesOf(m: Json, status: string | null): ApiRules {
  return {
    marketRef: str(m["ticker"]),
    resolutionSource: null,
    resolutionMechanism: null,
    resolvedBy: "kalshi",
    oracleBondUsd: null,
    challengeSeconds: null,
    fallbackResolution: null,
    clearBookOnStart: null,
    inPlayDelaySeconds: null,
    feeType: null,
    endDate: ms(m["latest_expiration_time"]),
    resolutionStatuses: status === null ? [] : [status],
  };
}

/**
 * Pair each event's two team markets and place the game on the schedule.
 * @param markets `KXNFLGAME` markets from `GET /markets`
 * @param games Mantua's schedule around the window
 * @returns one contract per team market of a scheduled game; others are left out
 */
export function kalshiContracts(
  markets: readonly Json[],
  games: readonly MatchGame[],
): VenueContract[] {
  const byEvent = new Map<string, Json[]>();
  for (const m of markets) {
    const event = str(m["event_ticker"]);
    if (event === null || !event.startsWith(`${GAME_SERIES}-`)) continue;
    if (str(m["mve_collection_ticker"]) !== null) continue; // a combo leg, not the game
    byEvent.set(event, [...(byEvent.get(event) ?? []), m]);
  }
  const out: VenueContract[] = [];
  for (const [event, ms2] of byEvent) {
    const key = parseEventTicker(event);
    if (!key || ms2.length !== 2) continue;
    const abbrOf = (m: Json) => (str(m["ticker"]) ?? "").slice(event.length + 1);
    const [a, b] = ms2 as [Json, Json];
    const away =
      key.teams === abbrOf(a) + abbrOf(b) ? a : key.teams === abbrOf(b) + abbrOf(a) ? b : null;
    if (away === null) continue;
    const home = away === a ? b : a;
    const awayAbbr = abbrOf(away);
    const homeAbbr = abbrOf(home);
    const homeKey = teamKeyFromAbbreviation(canonicalAbbr(homeAbbr));
    const awayKey = teamKeyFromAbbreviation(canonicalAbbr(awayAbbr));
    const game = games.find(
      (g) =>
        g.homeTeamKey === homeKey &&
        g.awayTeamKey === awayKey &&
        easternDate(new Date(g.kickoffMs)) === key.dateEastern,
    );
    const homeName = fullName(homeAbbr);
    const awayName = fullName(awayAbbr);
    if (!game || homeName === null || awayName === null) continue;
    for (const m of [away, home]) {
      const ticker = str(m["ticker"]);
      if (ticker === null) continue;
      const status = str(m["status"]);
      const bid = num(m["yes_bid_dollars"]);
      const ask = num(m["yes_ask_dollars"]);
      const abbr = abbrOf(m);
      out.push({
        venue: "kalshi",
        eventId: event,
        marketId: ticker,
        contractId: ticker,
        title: `${awayName} at ${homeName}`,
        marketKind: "moneyline",
        outcomeLabel: str(m["yes_sub_title"]) ?? abbr,
        line: null,
        rawWording: [str(m["rules_primary"]), str(m["rules_secondary"])]
          .filter((x) => x !== null)
          .join("\n\n"),
        status: statusOf(status),
        startsAt: game.kickoffMs,
        home: { name: homeName, alias: homeAbbr },
        away: { name: awayName, alias: awayAbbr },
        tickSize: tickOf(m),
        minOrderSize: null,
        stats: {
          volume24hUsd: null,
          volumeTotalUsd: null,
          openInterest: num(m["open_interest_fp"]),
          tradeCount: null,
          liquidityUsd: null,
        },
        venueUpdatedAt: ms(m["updated_time"]),
        quotedSpread: bid !== null && ask !== null && ask > 0 ? ask - bid : null,
        apiRules: apiRulesOf(m, status),
        result: resultOf(m),
      });
    }
  }
  return out;
}

/** 1 − q, exactly, at q's own number of decimals ("0.4400" → "0.5600"). */
export function complement(q: string): string | null {
  const t = q.trim();
  if (!/^(0|1)(?:\.\d{1,6})?$/.test(t)) return null;
  const dot = t.indexOf(".");
  const d = dot < 0 ? 0 : t.length - dot - 1;
  const scale = 10 ** d;
  const units = Math.round(Number(q) * scale);
  if (units < 0 || units > scale) return null;
  const c = scale - units;
  return d === 0
    ? String(c)
    : `${String(Math.floor(c / scale))}.${String(c % scale).padStart(d, "0")}`;
}

function levelsOf(v: unknown, flip: boolean): BookLevel[] | null {
  if (!Array.isArray(v)) return null;
  const out: BookLevel[] = [];
  for (const raw of v as unknown[]) {
    if (!Array.isArray(raw) || raw.length < 2) return null;
    const p = str(raw[0]);
    const n = str(raw[1]);
    const native = p === null ? null : flip ? complement(p) : p;
    const l = native !== null && n !== null ? level(native, n) : null;
    if (l === null) return null;
    out.push(l);
  }
  return out;
}

/**
 * One Kalshi order book as a snapshot of the market's YES.
 * @param ticker the market ticker (the contract)
 * @param body the response of `GET /markets/{ticker}/orderbook`
 * @param readAt when the read was made, unix ms (venue time and received time)
 * @param tickSize the market's tick, from discovery
 * @returns the snapshot, or null when the body or any level is invalid
 */
export function kalshiBook(
  ticker: string,
  body: unknown,
  readAt: number,
  tickSize: number | null,
): BookSnapshot | null {
  const ob = (body as Json | null)?.["orderbook_fp"] as Json | undefined;
  if (!ob) return null;
  const bids = levelsOf(ob["yes_dollars"], false);
  const asks = levelsOf(ob["no_dollars"], true);
  if (!bids || !asks) return null;
  const hash = createHash("sha256")
    .update(JSON.stringify([ob["yes_dollars"], ob["no_dollars"]]))
    .digest("hex")
    .slice(0, 16);
  return {
    venue: "kalshi",
    marketId: ticker,
    contractId: ticker,
    book: makeBook(bids, asks),
    venueTs: readAt,
    receivedAt: readAt,
    seq: null,
    hash: `computed:${hash}`,
    tickSize,
    lastTrade: null,
  };
}
