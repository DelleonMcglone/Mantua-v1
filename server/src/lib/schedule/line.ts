/**
 * The sportsbook line on a schedule league's game, read from the schedule
 * feed's odds block (multisport market parity, owner 2026-12-15).
 *
 * It is the book's posted moneyline with the vig removed. It is not a
 * Mantua forecast and no model touches it. It exists because the owner's
 * rule is that a market on these leagues opens only when a sportsbook line
 * exists for the game, and never from a guess.
 *
 * So this reader is strict where the NFL's is forgiving:
 * - moneylines only. The NFL reader falls back to the point spread with an
 *   NFL margin model; that formula is wrong for every other sport, so a
 *   game with no moneyline has no line here.
 * - a soccer game needs all three prices (home, draw, away). Two of three
 *   is no line.
 * - a price that does not parse, or a side under 1% or over 99% after the
 *   vig is removed, is no line.
 */
import { americanToProbability } from "../sports/espn-odds.ts";

export interface ScheduleLine {
  /** Home win, in basis points of probability, vig removed. */
  homeBps: number;
  /** Draw, for a sport where the result a market settles on can be level. */
  drawBps?: number;
  /** The sportsbook that posted it, as the feed names it. */
  book: string | null;
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

const MIN_BPS = 100;
const MAX_BPS = 9_900;
export const MAX_BOOK = 32;

/** One side's posted price: the latest ("close"), else the first ("open"). */
function price(moneyline: Rec | null, side: "home" | "away" | "draw"): number | null {
  const s = rec(moneyline?.[side]);
  const odds = text(rec(s?.["close"])?.["odds"]) ?? text(rec(s?.["open"])?.["odds"]);
  return odds === null ? null : americanToProbability(odds);
}

/**
 * The line on one game, or undefined when the feed posts none that can be
 * used. `threeWay` is true for a sport whose markets carry a draw.
 */
export function parseScheduleLine(
  competition: unknown,
  threeWay: boolean,
): ScheduleLine | undefined {
  const odds = rec(competition)?.["odds"];
  const first = Array.isArray(odds) ? rec(odds[0]) : null;
  if (!first) return undefined;
  const moneyline = rec(first["moneyline"]);
  const home = price(moneyline, "home");
  const away = price(moneyline, "away");
  if (home === null || away === null) return undefined;
  const draw = threeWay ? price(moneyline, "draw") : null;
  if (threeWay && draw === null) return undefined;

  const total = home + away + (draw ?? 0);
  // A book's prices sum to more than one (the vig). Anything else is not a
  // real posted market, and dividing by it would invent a line.
  if (!(total > 1) || total > 1.5) return undefined;
  const homeBps = Math.round((home / total) * 10_000);
  const drawBps = draw === null ? undefined : Math.round((draw / total) * 10_000);
  const awayBps = 10_000 - homeBps - (drawBps ?? 0);
  for (const bps of [homeBps, awayBps, ...(drawBps === undefined ? [] : [drawBps])]) {
    if (bps < MIN_BPS || bps > MAX_BPS) return undefined;
  }
  const book = text(rec(first["provider"])?.["name"]);
  return {
    homeBps,
    ...(drawBps !== undefined ? { drawBps } : {}),
    book: book === null ? null : book.replace(/\s+/g, " ").trim().slice(0, MAX_BOOK),
  };
}

/** The away side's share: what is left after home and any draw. */
export function awayBps(line: { homeBps: number; drawBps?: number | null | undefined }): number {
  return 10_000 - line.homeBps - (line.drawBps ?? 0);
}
