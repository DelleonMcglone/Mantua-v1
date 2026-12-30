/**
 * What the games and markets of a conversation are called. Some results of
 * the Sports Agent carry only an id (a simulated trade, a market's price),
 * and an id is never shown to a reader. The server names the games and
 * markets of each result beside it (`named`); what an earlier result said
 * fills in the rest, and is enough to show but not to confirm. A game or
 * market nothing has named stays unnamed. Pure.
 */
import type { NamedGame } from "../../../lib/named-game.ts";
import { arr, count, iso, rec, str, type Rec } from "../../visualizations/guards.ts";
import { easternTime, text } from "./fact-words.ts";

interface Sides {
  home: string;
  away: string;
}
/** A game as the server names it. */
interface ServerGame extends Sides {
  startsAt: string;
}
/** A combo as it was last quoted: a placed one comes back with its id alone. */
export interface QuotedCombo {
  stakeRaw: string;
  legs: readonly unknown[];
}
export interface KnownNames {
  /** Provider event id → its two sides, from any result. */
  games: ReadonlyMap<string, Sides>;
  /** Market id, lower case → what the market pays on. */
  markets: ReadonlyMap<string, string>;
  /** Provider event id → the game in the server's own schedule. */
  stated: ReadonlyMap<string, ServerGame>;
  /** Market id, lower case → the side it pays on. */
  sides: ReadonlyMap<string, { game: string; outcomeIndex: number }>;
  /** Market id, lower case → the combo last quoted on it. */
  combos: ReadonlyMap<string, QuotedCombo>;
}
export const NO_NAMES: KnownNames = {
  games: new Map(),
  markets: new Map(),
  stated: new Map(),
  sides: new Map(),
  combos: new Map(),
};
const keyOf = (id: unknown): string => (str(id) ?? "").toLowerCase();

/** Objects looked at in one result, and how deep, so a large one stays cheap. */
const MAX_VISITS = 4000;
const MAX_DEPTH = 7;

/** "A @ B" and "A at B" put the away side first; "A v B" the home side. */
function sidesOfMatchup(v: unknown): Sides | null {
  const s = text(v);
  const usual = s?.split(/ @ | at /);
  if (usual?.length === 2) return { away: usual[0], home: usual[1] };
  const threeWay = s?.split(" v ");
  return threeWay?.length === 2 ? { home: threeWay[0], away: threeWay[1] } : null;
}

function sidesOf(r: Rec): Sides | null {
  const home = text(r["homeTeam"]);
  const away = text(r["awayTeam"]);
  if (home !== null && away !== null) return { home, away };
  const team = text(r["team"]) ?? text(r["teamName"]);
  const other = text(r["opponent"]) ?? text(r["opponentName"]);
  const side = str(r["side"]);
  if (team !== null && other !== null) {
    if (side === "home" || r["outcomeIndex"] === 0) return { home: team, away: other };
    if (side === "away" || r["outcomeIndex"] === 1) return { home: other, away: team };
  }
  return sidesOfMatchup(r["matchup"]) ?? sidesOfMatchup(r["game"]);
}

const sideOf = (g: Sides, outcomeIndex: unknown): string | null =>
  outcomeIndex === 0
    ? `${g.home} to beat ${g.away}`
    : outcomeIndex === 1
      ? `${g.away} to beat ${g.home}`
      : outcomeIndex === 2
        ? `Draw, ${g.home} v ${g.away}`
        : null;

/** What a record says its market pays on. A Draw is never given a team's name. */
function marketOf(r: Rec, game: Sides | null): string | null {
  const known = game === null ? null : sideOf(game, r["outcomeIndex"]);
  if (known !== null) return known;
  if (r["outcomeIndex"] === 2) return "Draw";
  return text(r["outcomeLabel"]) ?? text(r["label"]);
}

/**
 * @param known the names so far
 * @param data a tool result
 * @returns the names with those the result adds; the same object when it adds none
 */
export function learnNames(known: KnownNames, data: unknown): KnownNames {
  const games = new Map(known.games);
  const markets = new Map(known.markets);
  let visits = 0;
  const visit = (value: unknown, depth: number, around: Sides | null): void => {
    if (depth > MAX_DEPTH || visits >= MAX_VISITS) return;
    if (Array.isArray(value)) {
      for (const v of value as unknown[]) visit(v, depth + 1, around);
      return;
    }
    const r = rec(value);
    if (r === null) return;
    visits += 1;
    const event = str(r["providerEventId"]);
    const own = sidesOf(r);
    // A row that names another game never takes the game around it.
    const game =
      own ??
      (event === null ? (sidesOf(rec(r["game"]) ?? {}) ?? around) : (games.get(event) ?? null));
    if (event !== null && own !== null && !games.has(event)) games.set(event, own);
    const name = (id: string | null, label: string | null): void => {
      const key = id?.toLowerCase();
      if (key !== undefined && label !== null && !markets.has(key)) markets.set(key, label);
    };
    name(str(r["marketId"]), marketOf(r, game));
    // A simulated trade and an analysis name the side beside the market, not in it.
    const inner = rec(r["market"]);
    if (inner !== null) name(str(inner["marketId"]), marketOf({ ...r, ...inner }, game));
    for (const v of Object.values(r)) if (typeof v === "object") visit(v, depth + 1, game);
  };
  visit(data, 0, null);
  const combos = learnCombo(known.combos, rec(data));
  return games.size === known.games.size &&
    markets.size === known.markets.size &&
    combos === known.combos
    ? known
    : { ...known, games, markets, combos };
}

function learnCombo(known: KnownNames["combos"], d: Rec | null): KnownNames["combos"] {
  const id = keyOf(d?.["marketId"]);
  const stakeRaw = str(d?.["stakeRaw"]);
  const legs = arr(d?.["legs"]);
  const last = known.get(id);
  return d?.["ok"] !== true ||
    id === "" ||
    stakeRaw === null ||
    legs.length === 0 ||
    (last !== undefined && last.legs === d["legs"] && last.stakeRaw === stakeRaw)
    ? known
    : new Map(known).set(id, { stakeRaw, legs });
}

/**
 * @param known the names so far
 * @param named the server's names for a result's games and markets; they replace what a result was read to say
 * @returns the names with those; the same object when nothing changes
 */
export function learnNamed(known: KnownNames, named: readonly NamedGame[] | undefined): KnownNames {
  const games = new Map(known.games);
  const markets = new Map(known.markets);
  const stated = new Map(known.stated);
  const sides = new Map(known.sides);
  let changed = false;
  const here = new Map<string, string>();
  for (const raw of arr(named)) {
    const n = rec(raw);
    const event = str(n?.["providerEventId"]);
    const home = text(n?.["homeTeam"]);
    const away = text(n?.["awayTeam"]);
    const startsAt = str(n?.["startsAt"]);
    if (n === null || event === null || home === null || away === null) continue;
    if (startsAt === null || iso(startsAt) === null) continue;
    // One id for two games names neither.
    const said = JSON.stringify([home, away, startsAt]);
    if ((here.get(event) ?? said) !== said) {
      changed = stated.delete(event) || changed;
      continue;
    }
    here.set(event, said);
    const was = stated.get(event);
    if (was?.home !== home || was.away !== away || was.startsAt !== startsAt) {
      changed = true;
      stated.set(event, { home, away, startsAt });
      games.set(event, { home, away });
    }
    const market = keyOf(n["marketId"]);
    const outcomeIndex = count(n["outcomeIndex"]);
    const label = sideOf({ home, away }, outcomeIndex);
    if (market === "" || outcomeIndex === null || label === null) continue;
    if (markets.get(market) !== label || !sides.has(market)) {
      changed = true;
      markets.set(market, label);
      sides.set(market, { game: event, outcomeIndex });
    }
  }
  return changed ? { ...known, games, markets, stated, sides } : known;
}

/** A side of a game, named well enough to put money on. */
export interface NamedSide {
  /** "Mesa Foxes" or "Draw, Harbor Gulls v Mesa Foxes". */
  side: string;
  /** "Mesa Foxes at Harbor Gulls, Thu, Dec 10, 8:15 PM ET". */
  game: string;
  /** Both in one line. */
  line: string;
}

/** The side of a game by the server's own names, or null when it named none. */
export function namedSide(
  names: KnownNames | undefined,
  id: unknown,
  outcomeIndex: unknown,
): NamedSide | null {
  const g = names?.stated.get(str(id) ?? "");
  const when = easternTime(g?.startsAt);
  const long = g === undefined ? null : sideOf(g, outcomeIndex);
  if (g === undefined || when === null || long === null) return null;
  return {
    side: outcomeIndex === 0 ? g.home : outcomeIndex === 1 ? g.away : long,
    game: `${g.away} at ${g.home}, ${when}`,
    line: `${long}, ${when}`,
  };
}

/** The side a market pays on, by the server's own names, or null. */
export function namedMarket(names: KnownNames | undefined, marketId: unknown): NamedSide | null {
  const s = names?.sides.get(keyOf(marketId));
  return s === undefined ? null : namedSide(names, s.game, s.outcomeIndex);
}

/** The games of one result, each once: "Mesa Foxes at Harbor Gulls, Thu, Dec 10, 8:15 PM ET". */
export function gamesNamed(named: readonly NamedGame[] | undefined): string[] {
  const own = learnNamed(NO_NAMES, named);
  return [...own.stated.keys()].flatMap((id) => namedSide(own, id, 0)?.game ?? []);
}

/** The arguments of a step; one that gave no market or game takes the only one its result is about. */
export function argsWithNamed(args: Rec, named: readonly NamedGame[] | undefined): Rec {
  const only = named?.length === 1 ? named[0] : undefined;
  return only === undefined ? args : { ...only, ...args };
}

/** "Mesa Foxes at Harbor Gulls", or null for a game no result has named. */
export function gameName(names: KnownNames | undefined, id: unknown): string | null {
  const g = names?.games.get(str(id) ?? "");
  return g === undefined ? null : `${g.away} at ${g.home}`;
}

/** The side a trade on a game is for: the team, "Draw, A v B", or "Home side" when the game has no name. */
export function sideName(
  names: KnownNames | undefined,
  id: unknown,
  outcomeIndex: unknown,
): string | null {
  const i = count(outcomeIndex);
  const g = names?.games.get(str(id) ?? "");
  if (i === 2) return g === undefined ? "Draw" : sideOf(g, 2);
  if (i === 0) return g?.home ?? "Home side";
  if (i === 1) return g?.away ?? "Away side";
  return null;
}

/** What a market pays on, or null when no result has named it. */
export const marketName = (names: KnownNames | undefined, id: unknown): string | null =>
  names?.markets.get(keyOf(id)) ?? null;
