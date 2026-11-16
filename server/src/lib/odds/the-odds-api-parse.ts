/**
 * Task 001 (D-152) — The Odds API v4 payloads into the provider shape.
 *
 * Every field is read as `unknown` and validated; a node that does not
 * parse (an event without teams, a market with a non-numeric price) is
 * counted in `rejected` and left out, so the fetch ledger can show how
 * much of a response was unusable instead of the row vanishing. An event
 * the provider lists twice in one response (seen at week boundaries) is
 * kept once and the copy counted, so one write never touches a key twice.
 * Pure.
 */

import type { OddsBookmaker, OddsEvent, OddsMarket, OddsOutcome } from "./provider.ts";

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;
const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const arr = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : null);
const ms = (v: unknown): number | null => {
  const t = Date.parse(str(v) ?? "");
  return Number.isFinite(t) ? t : null;
};

export interface HistoricalEnvelope {
  snapshotMs: number;
  previousMs: number | null;
  nextMs: number | null;
  data: unknown;
}

/** The `{timestamp, previous_timestamp, next_timestamp, data}` wrapper of a historical call. */
export function parseHistoricalEnvelope(payload: unknown): HistoricalEnvelope | null {
  const r = rec(payload);
  const snapshotMs = ms(r?.["timestamp"]);
  if (!r || snapshotMs === null || !("data" in r)) return null;
  return {
    snapshotMs,
    previousMs: ms(r["previous_timestamp"]),
    nextMs: ms(r["next_timestamp"]),
    data: r["data"],
  };
}

function parseOutcome(raw: unknown): OddsOutcome | null {
  const o = rec(raw);
  const name = str(o?.["name"]);
  const price = num(o?.["price"]);
  if (!o || !name || price === undefined || !Number.isInteger(price)) return null;
  const point = num(o["point"]);
  return point === undefined ? { name, price } : { name, price, point };
}

function parseMarket(raw: unknown): OddsMarket | null {
  const m = rec(raw);
  const key = str(m?.["key"]);
  const outcomes = arr(m?.["outcomes"]);
  if (!m || !key || !outcomes) return null;
  const parsed = outcomes.map(parseOutcome);
  if (parsed.some((o) => o === null)) return null;
  return { key, lastUpdateMs: ms(m["last_update"]), outcomes: parsed as OddsOutcome[] };
}

/**
 * The events array of either endpoint.
 * @returns the usable events and how many nodes (events, bookmakers, markets) were rejected
 */
export function parseEvents(payload: unknown): { events: OddsEvent[]; rejected: number } {
  const list = arr(payload);
  if (!list) return { events: [], rejected: 1 };
  let rejected = 0;
  const events: OddsEvent[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const e = rec(raw);
    const id = str(e?.["id"]);
    const home = str(e?.["home_team"]);
    const away = str(e?.["away_team"]);
    const commenceMs = ms(e?.["commence_time"]);
    if (!e || !id || !home || !away || commenceMs === null || seen.has(id)) {
      rejected += 1;
      continue;
    }
    seen.add(id);
    const bookmakers: OddsBookmaker[] = [];
    for (const b of arr(e["bookmakers"]) ?? []) {
      const br = rec(b);
      const key = str(br?.["key"]);
      if (!br || !key) {
        rejected += 1;
        continue;
      }
      const markets: OddsMarket[] = [];
      for (const m of arr(br["markets"]) ?? []) {
        const parsed = parseMarket(m);
        if (parsed) markets.push(parsed);
        else rejected += 1;
      }
      if (markets.length > 0)
        bookmakers.push({
          key,
          title: str(br["title"]) ?? key,
          lastUpdateMs: ms(br["last_update"]),
          markets,
        });
    }
    events.push({
      providerEventId: id,
      commenceMs,
      homeTeamName: home,
      awayTeamName: away,
      bookmakers,
    });
  }
  return { events, rejected };
}
