/**
 * Task 030 — ESPN site API (approved 2026-11-23, established tier) to
 * source records. News items keep only the headline and the short
 * description; premium items keep the headline only (paywalled). Injury
 * entries keep the status, ESPN's short comment and the status date.
 * Athlete and team ids ride as hints for entity linking. Every string is
 * sanitized: it is untrusted text.
 */

import { teamKeyFromAbbreviation } from "../../odds/team-map.ts";
import { sanitize } from "../excerpt.ts";
import type { RecordHints, SourceRecord } from "../types.ts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null;
const str = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v : typeof v === "number" ? String(v) : null;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const team = (abbr: string | null): string[] =>
  abbr ? [teamKeyFromAbbreviation(abbr).replace(/^nfl:/, "")] : [];

function hints(): RecordHints {
  return {
    espnAthleteIds: [],
    sportradarPlayerIds: [],
    gsisIds: [],
    teams: [],
    names: [],
    positions: {},
  };
}

/** ESPN writes "2026-11-23T16:31Z" without seconds; Date.parse accepts both. */
const ms = (v: unknown): number | null => {
  const s = str(v);
  const t = s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? t : null;
};

/**
 * @param payload the /news response
 * @param retrievedMs when it was fetched
 * @returns one record per story or headline item; media and recaps are skipped
 */
export function espnNewsRecords(payload: unknown, retrievedMs: number): SourceRecord[] {
  const out: SourceRecord[] = [];
  for (const raw of arr(obj(payload)?.["articles"])) {
    const a = obj(raw);
    const id = str(a?.["id"]);
    const type = str(a?.["type"]);
    const published = ms(a?.["published"]);
    const headline = str(a?.["headline"]);
    if (!a || !id || !headline || published === null) continue;
    if (type !== "Story" && type !== "HeadlineNews") continue;
    const paywalled = a["premium"] === true;
    const desc = paywalled ? null : str(a["description"]);
    const h = hints();
    for (const c of arr(a["categories"])) {
      const cat = obj(c);
      if (cat?.["type"] === "athlete") {
        const aid = str(cat["athleteId"]);
        if (aid) h.espnAthleteIds.push(aid);
        const name = str(cat["description"]);
        if (name) h.names.push(sanitize(name));
      }
      if (cat?.["type"] === "team") h.teams.push(...team(str(obj(cat["team"])?.["abbreviation"])));
    }
    out.push({
      id: `espn_site:news:${id}`,
      sourceId: "espn_site",
      feed: "news",
      url: str(obj(obj(a["links"])?.["web"])?.["href"]),
      outlet: "ESPN",
      tier: "established",
      publishedMs: published,
      retrievedMs,
      revision: str(a["lastModified"]) ?? String(published),
      text: sanitize(desc ? `${headline}. ${desc}` : headline),
      status: null,
      hints: h,
      paywalled,
    });
  }
  return out;
}

const athleteId = (href: string | null): string | null =>
  href ? (/\/id\/(\d+)/.exec(href)?.[1] ?? null) : null;

/**
 * @param payload the /injuries response
 * @param retrievedMs when it was fetched
 * @returns one record per listed player whose status is not Active
 */
export function espnInjuryRecords(payload: unknown, retrievedMs: number): SourceRecord[] {
  const out: SourceRecord[] = [];
  for (const t of arr(obj(payload)?.["injuries"])) {
    for (const raw of arr(obj(t)?.["injuries"])) {
      const i = obj(raw);
      const ath = obj(i?.["athlete"]);
      const status = str(i?.["status"]);
      const when = ms(i?.["date"]);
      const name = str(ath?.["displayName"]);
      const id = str(i?.["id"]);
      if (!i || !ath || !status || status === "Active" || when === null || !name || !id) continue;
      const href = str(obj(arr(ath["links"])[0])?.["href"]);
      const pos = str(obj(ath["position"])?.["abbreviation"]);
      const h = hints();
      const aid = athleteId(href);
      if (aid) h.espnAthleteIds.push(aid);
      h.teams.push(...team(str(obj(ath["team"])?.["abbreviation"])));
      h.names.push(sanitize(name));
      if (pos) h.positions[sanitize(name)] = pos;
      const comment = str(i["shortComment"]);
      out.push({
        id: `espn_site:injuries:${id}`,
        sourceId: "espn_site",
        feed: "injuries",
        url: href,
        outlet: "ESPN",
        tier: "established",
        publishedMs: when,
        retrievedMs,
        revision: `${status}|${String(when)}`,
        text: sanitize(`${name} (${pos ?? "?"}) status: ${status}.${comment ? ` ${comment}` : ""}`),
        status: sanitize(status),
        hints: h,
        paywalled: false,
      });
    }
  }
  return out;
}
