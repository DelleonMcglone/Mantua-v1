/**
 * Task 030 — runs one allowlisted tool call against injected read-only
 * readers. Source records are limited to the scope's teams, remembered as
 * "retrieved in this run" (the only records a finding may cite), flagged
 * when their text looks like an instruction, and returned inside the
 * untrusted-data envelope. Unknown tools and out-of-scope games are
 * refused with an error result, never executed.
 */

import { detectInjection, MAX_ARRAY_ITEMS, wrapExternalResult } from "../../agent/untrusted.ts";
import type { InjuryRow } from "../../adjust/injuries.ts";
import type { CanonicalGame } from "../../odds/schedule.ts";
import type { PricePoint } from "../checks.ts";
import type { Scope, SourceRecord } from "../types.ts";
import { isAllowedTool } from "./tools.ts";

/** What the tools read; every method is a read. */
export interface ResearchReaders {
  records(sourceId: string, feed: string): Promise<SourceRecord[]>;
  game(gameId: string): CanonicalGame | null;
  injuryInputs(gameId: string, atMs: number): InjuryRow[];
  market(gameId: string, atMs: number): { venue: string; series: PricePoint[] } | null;
  findings(gameId: string): { key: string; version: number; status: string; claim: string }[];
}

export interface RunState {
  scope: Scope;
  /** Records the agent was shown, by id. */
  retrieved: Map<string, SourceRecord>;
  /** Record ids whose text looked like an instruction. */
  suspicious: Set<string>;
  toolCalls: number;
}

const iso = (ms: number): string => new Date(ms).toISOString();

function scopeTeams(state: RunState, readers: ResearchReaders): Set<string> {
  const out = new Set<string>();
  for (const id of state.scope.gameIds) {
    const g = readers.game(id);
    if (g) [g.homeTeamKey, g.awayTeamKey].forEach((k) => out.add(k.replace(/^nfl:/, "")));
  }
  return out;
}

/**
 * @param name the tool the model asked for
 * @param input its arguments
 * @param state the run's state (scope, retrieved records)
 * @param readers the read-only data access
 * @returns the result to hand back, and whether it is an error
 */
export async function executeTool(
  name: string,
  input: Record<string, unknown>,
  state: RunState,
  readers: ResearchReaders,
): Promise<{ content: unknown; isError: boolean }> {
  if (!isAllowedTool(name))
    return { content: { error: `tool ${name} is not available` }, isError: true };
  state.toolCalls += 1;
  if (name === "list_source_records") {
    const teams = scopeTeams(state, readers);
    let all: SourceRecord[];
    try {
      all = await readers.records(String(input["sourceId"]), String(input["feed"]));
    } catch (e) {
      return {
        content: {
          error: `the feed could not be read: ${e instanceof Error ? e.message : String(e)}`,
        },
        isError: true,
      };
    }
    const recs = all
      .filter((r) => r.publishedMs <= state.scope.asOfMs && r.hints.teams.some((t) => teams.has(t)))
      .sort((a, b) => b.publishedMs - a.publishedMs)
      .slice(0, MAX_ARRAY_ITEMS); // the envelope keeps no more; the agent may cite only what it saw
    for (const r of recs) {
      state.retrieved.set(r.id, r);
      if (detectInjection(r.text).length > 0) state.suspicious.add(r.id);
    }
    const rows = recs.map((r) => ({
      id: r.id,
      outlet: r.outlet,
      tier: r.tier,
      publishedAt: iso(r.publishedMs),
      status: r.status,
      paywalled: r.paywalled,
      text: r.text,
    }));
    return { content: wrapExternalResult(name, rows), isError: false };
  }
  const gameId = String(input["gameId"]);
  if (!state.scope.gameIds.includes(gameId))
    return { content: { error: `game ${gameId} is not in this run's scope` }, isError: true };
  const at = state.scope.asOfMs;
  if (name === "get_mantua_game") {
    const g = readers.game(gameId);
    return g
      ? {
          content: { gameId, home: g.homeTeamKey, away: g.awayTeamKey, kickoff: iso(g.kickoffMs) },
          isError: false,
        }
      : { content: { error: "unknown game" }, isError: true };
  }
  if (name === "get_mantua_injury_inputs")
    return {
      content: readers.injuryInputs(gameId, at).map((r) => ({
        team: r.team,
        playerId: r.playerId,
        position: r.position,
        status: r.status,
      })),
      isError: false,
    };
  if (name === "get_mantua_market") {
    const m = readers.market(gameId, at);
    const last = m?.series
      .filter((p) => p.ms <= at)
      .sort((a, b) => a.ms - b.ms)
      .at(-1);
    return {
      content:
        m && last
          ? { venue: m.venue, mid: last.mid, at: iso(last.ms) }
          : { venue: null, mid: null },
      isError: false,
    };
  }
  return { content: readers.findings(gameId), isError: false };
}
