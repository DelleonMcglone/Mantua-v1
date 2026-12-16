/**
 * The sportsbook line on a schedule game with no Mantua market yet
 * (owner, 2026-12-15: these pages show facts and odds).
 *
 * It is the book's moneyline with the vig removed, as the server reads it
 * (server/src/lib/schedule/line.ts). It is the book's view, labelled by
 * its book, never a Mantua price or forecast, and nothing here is
 * tradable: a game with a market shows the market's own prices instead.
 */
import type { SlateEvent } from "../use-slate.ts";

export interface BookLinePart {
  label: string;
  percent: number;
}

export interface BookLineView {
  /** "DraftKings line", or "Sportsbook line" when the book is not named. */
  title: string;
  /** In the order the row lists the sides, then the Draw. */
  parts: BookLinePart[];
}

const pct = (bps: number): number => Math.round(bps / 100);

/**
 * The line to show, or null: none for a game with a market (its prices are
 * shown), a finished game, or a game with no line.
 */
export function bookLineView(
  event: Pick<SlateEvent, "referenceLine" | "liveOdds" | "status" | "home" | "away">,
  homeFirst: boolean,
): BookLineView | null {
  const line = event.referenceLine;
  if (!line || event.liveOdds === true || event.status === "final") return null;
  const label = (t: SlateEvent["home"]) => t.abbreviation || t.name;
  const home = { label: label(event.home), percent: pct(line.homeBps) };
  const away = { label: label(event.away), percent: pct(line.awayBps) };
  const parts = homeFirst ? [home, away] : [away, home];
  if (typeof line.drawBps === "number") parts.push({ label: "Draw", percent: pct(line.drawBps) });
  return { title: line.book ? `${line.book} line` : "Sportsbook line", parts };
}
