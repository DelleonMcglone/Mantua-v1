/**
 * A result that is not a finding: not found, ambiguous, unavailable, not
 * enough data. The card says so in words, with what the result offers
 * instead (the names it could mean, the nearest game). The server's own
 * note is used only where it is written for a reader. Pure.
 */
import { arr, rec, str, type Rec } from "../../visualizations/guards.ts";
import { card, pairs, type FactCard } from "./fact-card.ts";
import { gameLine, readerNote, text } from "./fact-words.ts";

/** What each status means when the result has no note a reader can use. */
const MEANING: Readonly<Partial<Record<string, string>>> = {
  not_found: "Mantua found nothing that matches.",
  no_match: "No game matches that search.",
  unavailable: "Mantua does not have this data right now.",
  not_available: "Mantua does not have this data right now.",
  unknown_league: "Mantua does not cover that league here.",
  bad_input: "Name a team or a game to look up.",
  insufficient_data: "There is not enough data on record yet.",
  unknown_version: "No finished game is recorded under that version.",
};

/** What is missing, where the tool says more than the status does. */
const UNAVAILABLE: Readonly<Partial<Record<string, string>>> = {
  get_play_by_play:
    "No plays are stored for this part of the game. Plays are kept for games in play and games that have just finished.",
  mantua_prediction_market_prices:
    "Polymarket and Kalshi could not be read just now, so there are no prices to compare.",
  mantua_research_further: "The research for this game is not available right now.",
};

/** "Did you mean" names: a team with its league, or a player with the team. */
const names = (v: unknown): string[] =>
  arr(v).flatMap((raw) => {
    const r = rec(raw);
    const name = text(r?.["name"]);
    const of = text(r?.["team"]) ?? text(r?.["league"])?.toUpperCase() ?? null;
    return name === null ? [] : [of === null ? name : `${name} (${of})`];
  });

function meaning(tool: string, status: string, data: Rec): string {
  if (status === "ambiguous") {
    const options = names(data["didYouMean"]);
    const said = "More than one match for that name.";
    return options.length > 0 ? `${said} Did you mean: ${options.join(", ")}?` : said;
  }
  const specific = status === "unavailable" ? UNAVAILABLE[tool] : undefined;
  return (
    specific ??
    readerNote(data["note"]) ??
    readerNote(data["reason"]) ??
    MEANING[status] ??
    "Mantua has nothing to show for this."
  );
}

/**
 * @param tool the tool that answered
 * @param title the card's title
 * @param data the result
 * @returns the result in words, or null when it is a finding to draw
 */
export function statusCard(tool: string, title: string, data: Rec): FactCard | null {
  if (typeof data["error"] === "string") {
    const known = arr(data["conferences"]).flatMap((c) => text(c) ?? []);
    return card(title, {
      facts: [readerNote(data["error"]) ?? "Mantua could not look this up."],
      notes: [known.length > 0 ? `Conferences: ${known.join(", ")}.` : null],
    });
  }
  const status = str(data["status"]);
  // The weather's own statuses are all findings; its adapter words them.
  if (status === null || status === "ok" || tool === "get_stadium_weather") return null;
  return card(title, {
    facts: [meaning(tool, status, data)],
    pairs: pairs([
      ["Game", gameLine(data["game"])],
      ["Nearest game", gameLine(data["nearestGame"])],
      ["Latest game", gameLine(data["latestGame"])],
    ]),
  });
}
