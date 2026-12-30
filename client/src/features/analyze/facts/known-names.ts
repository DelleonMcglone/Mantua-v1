/**
 * What the games and markets of a conversation are called. Some results of
 * the Sports Agent carry only an id (a simulated trade, a market's price),
 * and an id is never shown to a reader: the name comes from an earlier
 * result that gave both. A game or market no result has named stays
 * unnamed. Pure.
 */
import { count, rec, str, type Rec } from "../../visualizations/guards.ts";
import { text } from "./fact-words.ts";

interface Sides {
  home: string;
  away: string;
}
export interface KnownNames {
  /** Provider event id → its two sides. */
  games: ReadonlyMap<string, Sides>;
  /** Market id, lower case → what the market pays on. */
  markets: ReadonlyMap<string, string>;
}
export const NO_NAMES: KnownNames = { games: new Map(), markets: new Map() };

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
  return games.size === known.games.size && markets.size === known.markets.size
    ? known
    : { games, markets };
}

/** "Mesa Foxes at Harbor Gulls", or null for a game no result has named. */
export function gameName(names: KnownNames | undefined, id: unknown): string | null {
  const g = names?.games.get(str(id) ?? "");
  return g === undefined ? null : `${g.away} at ${g.home}`;
}

/** The side a trade on a game is for: the team, "Draw", or "Home side" when the game has no name. */
export function sideName(
  names: KnownNames | undefined,
  id: unknown,
  outcomeIndex: unknown,
): string | null {
  const i = count(outcomeIndex);
  const g = names?.games.get(str(id) ?? "");
  if (i === 2) return "Draw";
  if (i === 0) return g?.home ?? "Home side";
  if (i === 1) return g?.away ?? "Away side";
  return null;
}

/** What a market pays on, or null when no result has named it. */
export const marketName = (names: KnownNames | undefined, id: unknown): string | null =>
  names?.markets.get((str(id) ?? "").toLowerCase()) ?? null;
