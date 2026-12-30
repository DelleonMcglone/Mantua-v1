/**
 * B4: how a model that may not read the schedule or a venue's contract list
 * still works on the game the user named. The app finds the game and its win
 * contract from the user's words and gives the model a stand-in for each
 * ("game-1", "contract-1"), good for this request only. A tool called with a
 * stand-in is run with the real id, which the model never sees. The user sees
 * what was found.
 */

import { z } from "zod";
import { HANDLE } from "../inference-gate/model-view.ts";
import { nflTeamsNamed } from "../sports/nfl-team-words.ts";
import { getMarket } from "../venue-data/read.ts";
import { scheduleGames } from "../venue-data/store-mappings.ts";
import type { AssistantTool } from "./registry.ts";
import { easternText } from "../eastern-text.ts";

const DAY_MS = 86_400_000;
/** A game in play is still the team's current one. */
const IN_PLAY_MS = 5 * 3_600_000;
const HORIZON_MS = 14 * DAY_MS;

/**
 * What a stand-in resolves to when nothing was found: well formed, so that a
 * tool's schema takes it, and no game's or contract's. A tool given one is
 * not run (`notFound`), and only the user's screen says so.
 */
const NOTHING = { game: "0000_00_AAA_BBB", contract: "no-contract-found" } as const;

/** @returns what the user is shown when the call rests on a game or contract that was not found; null when it does not */
export const notFound = (input: unknown): { refused: string } | null =>
  holdsNothing(input)
    ? { refused: "Mantua found no such game or contract, so this was not run." }
    : null;

const holdsNothing = (v: unknown): boolean =>
  v === NOTHING.game ||
  v === NOTHING.contract ||
  (v !== null && typeof v === "object" && Object.values(v).some(holdsNothing));

/** The only fields a stand-in is replaced in: no tool that repeats its input to the model has one. */
export const ID_FIELDS: ReadonlySet<string> = new Set(["gameId", "contractId"]);

/** The stand-ins of one request. */
export class Handles {
  private readonly ids = new Map<string, string>();
  private readonly names = new Map<string, string>();

  /**
   * @param asked the teams asked for, as Mantua's own codes
   * @param found the id, or null when nothing was found
   * @returns the stand-in for what was asked. It is the same for the same
   *   question and new for any other, even when both lead to one game: equal
   *   stand-ins would say that two teams meet.
   */
  for(kind: "game" | "contract", asked: string, found: string | null): string {
    const id = found ?? NOTHING[kind];
    const key = `${kind}:${asked}`;
    const known = this.names.get(key);
    if (known) return known;
    const n = [...this.names.keys()].filter((k) => k.startsWith(`${kind}:`)).length + 1;
    const name = `${kind}-${String(n)}`;
    this.names.set(key, name);
    this.ids.set(name, id);
    return name;
  }

  /** @returns the input with the stand-ins in its id fields replaced by their ids */
  readonly resolve = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(this.resolve);
    if (input === null || typeof input !== "object") return input;
    return Object.fromEntries(
      Object.entries(input).map(([k, v]: [string, unknown]) => [
        k,
        ID_FIELDS.has(k) && typeof v === "string" && HANDLE.test(v)
          ? (this.ids.get(v) ?? v)
          : this.resolve(v),
      ]),
    );
  };
}

const teamWords = z.string().trim().min(2).max(40);

/** @param handles where the stand-ins of this request are kept */
export const findContractTool = (
  handles: Handles,
): AssistantTool<{ team: string; opponent: string | null }> => ({
  name: "find_contract",
  description:
    'Find the next NFL game of a team the user named (in play, or in the next 14 days) and that team\'s win contract. Pass the user\'s own words for the team, and for the opponent when they named one. Returns the stand-ins "game-1" and "contract-1": use them wherever another tool takes a gameId or a contractId. "several" means the words fit more than one team: ask which. "none" means they fit no NFL team.',
  kind: "read",
  external: false,
  input: z.object({ team: teamWords, opponent: teamWords.nullable().default(null) }).strict(),
  run: async ({ team, opponent }, { db, now }) => {
    // Decided on Mantua's own list of names alone, so the model may be told it.
    const teams = nflTeamsNamed(team);
    const others = opponent === null ? [] : nflTeamsNamed(opponent);
    const code = teams.at(0);
    if (code === undefined || (opponent !== null && others.length === 0))
      return { match: "none", game: null, contract: null };
    if (teams.length > 1 || others.length > 1)
      return { match: "several", game: null, contract: null };
    const key = `nfl:${code}`;
    const against = others.map((c) => `nfl:${c}`);
    const next = (await scheduleGames(db, { from: now - IN_PLAY_MS, to: now + HORIZON_MS }))
      .filter((g) => {
        const sides = [g.homeTeamKey, g.awayTeamKey];
        return sides.includes(key) && against.every((a) => a !== key && sides.includes(a));
      })
      .sort((a, b) => a.kickoffMs - b.kickoffMs)
      .at(0);
    const wins = next
      ? (await getMarket(db, next.gameId, now, ["polymarket"])).contracts.filter(
          (c) =>
            c.contract.venue === "polymarket" &&
            c.mapping.status === "mapped" &&
            c.mapping.outcome?.kind === "winner" &&
            c.mapping.outcome.teamKey === key,
        )
      : [];
    const asked = [code, ...others].join(" ");
    const win = wins.length === 1 ? wins.at(0) : undefined;
    return {
      match: "one",
      game: handles.for("game", asked, next?.gameId ?? null),
      contract: handles.for("contract", asked, win?.contract.contractId ?? null),
      found: next
        ? {
            gameId: next.gameId,
            home: next.homeTeamKey,
            away: next.awayTeamKey,
            kickoff: easternText(new Date(next.kickoffMs)),
          }
        : "No game of this team is on the schedule in the next 14 days.",
      winContract: win
        ? { contractId: win.contract.contractId, outcome: win.contract.outcomeLabel }
        : "No single win contract of this team is matched to that game.",
    };
  },
});
