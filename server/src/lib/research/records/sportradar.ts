/**
 * Task 030 — Sportradar NFL (official tier) to source records: weekly
 * injuries (game status with practice status, nfl-weekly-injuries) and
 * daily transactions (IR moves, signings, suspensions,
 * nfl-daily-transactions). The latest injury row per player is used, as
 * in `parseSportradarInjuries`. Sportradar player ids ride as hints.
 */

import { teamKeyFromAbbreviation } from "../../odds/team-map.ts";
import { sanitize } from "../excerpt.ts";
import type { SourceRecord } from "../types.ts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null;
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const ms = (v: string | null): number | null => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};
const code = (alias: string | null): string[] =>
  alias ? [teamKeyFromAbbreviation(alias).replace(/^nfl:/, "")] : [];

function record(
  key: string,
  feed: string,
  name: string,
  playerId: string,
  team: string[],
  pos: string | null,
): Omit<SourceRecord, "publishedMs" | "retrievedMs" | "revision" | "text" | "status"> {
  return {
    id: `sportradar_nfl:${feed}:${key}`,
    sourceId: "sportradar_nfl",
    feed,
    url: null,
    outlet: "Sportradar (NFL official data)",
    tier: "official",
    hints: {
      espnAthleteIds: [],
      sportradarPlayerIds: [playerId],
      gsisIds: [],
      teams: team,
      names: [sanitize(name)],
      positions: pos ? { [sanitize(name)]: pos } : {},
    },
    paywalled: false,
  };
}

/**
 * @param payload a weekly-injuries response
 * @param retrievedMs when it was fetched
 */
export function sportradarInjuryRecords(payload: unknown, retrievedMs: number): SourceRecord[] {
  const out: SourceRecord[] = [];
  for (const t of arr(obj(payload)?.["teams"])) {
    const alias = str(obj(t)?.["alias"]);
    for (const p of arr(obj(t)?.["players"])) {
      const pl = obj(p);
      const id = str(pl?.["id"]);
      const name = str(pl?.["name"]);
      if (!pl || !id || !name) continue;
      const rows = arr(pl["injuries"])
        .map(obj)
        .filter((r): r is Obj => r !== null && str(r["status"]) !== null)
        .sort((a, b) => (ms(str(b["status_date"])) ?? 0) - (ms(str(a["status_date"])) ?? 0));
      const r = rows.at(0);
      const when = r ? ms(str(r["status_date"])) : null;
      if (!r || when === null) continue;
      const status = str(r["status"]) ?? "";
      const practice = str(obj(r["practice"])?.["status"]);
      const pos = str(pl["position"]);
      const injury = str(r["primary"]);
      out.push({
        ...record(`${id}:${String(when)}`, "weekly_injuries", name, id, code(alias), pos),
        publishedMs: when,
        retrievedMs,
        revision: `${status}|${practice ?? ""}|${String(when)}`,
        text: sanitize(
          `${name} (${pos ?? "?"}, ${alias ?? "?"}) game status: ${status}${injury ? ` (${injury})` : ""}.${practice ? ` Practice: ${practice}.` : ""}`,
        ),
        status: sanitize(status),
      });
    }
  }
  return out;
}

/**
 * @param payload a daily-transactions response
 * @param retrievedMs when it was fetched
 */
export function sportradarTransactionRecords(
  payload: unknown,
  retrievedMs: number,
): SourceRecord[] {
  const out: SourceRecord[] = [];
  for (const p of arr(obj(payload)?.["players"])) {
    const pl = obj(p);
    const pid = str(pl?.["id"]);
    const name = str(pl?.["name"]);
    if (!pl || !pid || !name) continue;
    for (const x of arr(pl["transactions"])) {
      const tx = obj(x);
      const id = str(tx?.["id"]);
      const desc = str(tx?.["desc"]);
      const when = ms(str(tx?.["last_modified"]));
      if (!tx || !id || !desc || when === null) continue;
      const teams = [
        ...code(str(obj(tx["from_team"])?.["alias"])),
        ...code(str(obj(tx["to_team"])?.["alias"])),
      ];
      out.push({
        ...record(id, "daily_transactions", name, pid, [...new Set(teams)], str(pl["position"])),
        publishedMs: when,
        retrievedMs,
        revision: str(tx["last_modified"]) ?? String(when),
        text: sanitize(desc),
        status: str(tx["transaction_type"]),
      });
    }
  }
  return out;
}
