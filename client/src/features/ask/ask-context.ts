import type { AskView } from "./ask-state.ts";

/**
 * What the page behind the assistant offers it: the game in view on a
 * market page, a schedule-only league's day, the home page's Featured
 * Matchup, or the signed-in user's portfolio on the profile. Pure.
 * The offer is one button in the panel; nothing is sent until it is pressed,
 * and portfolio context is never offered signed out.
 *
 * A league with no market is never offered as something to analyze or
 * trade: its game or schedule is asked about as facts.
 */
export interface AskContextInput {
  routeKind: string;
  /** The game selected on a league's market page, if any. */
  game: { away: string; home: string } | null;
  /** The league a market route shows, and whether it has markets. */
  league?: { label: string; tradable: boolean } | null;
  /** The home page's Featured Matchup, its two sides already in the card's
   *  order and joined the card's way ("A at B", or "A vs B" in soccer), and
   *  the one team its question names: Mantua chose this game, so its question
   *  does not tell the model who plays whom (D-203). */
  featured?: { matchup: string; team: string; league: string; tradable: boolean } | null;
  authenticated: boolean;
}

export interface AskContext {
  /** What the page is about, in the page's own words. */
  label: string;
  /** The button. */
  cta: string;
  /** What pressing it asks. */
  prompt: string;
  /** Which conversation answers it. */
  view: AskView;
}

export function askContext(input: AskContextInput): AskContext | null {
  if (input.routeKind === "market" && input.game) {
    const matchup = `${input.game.away} at ${input.game.home}`;
    return {
      label: matchup,
      cta: "Analyze this game",
      prompt: `Analyze ${matchup}`,
      view: "analyze",
    };
  }
  if (input.routeKind === "market" && input.league && !input.league.tradable) {
    return {
      label: `${input.league.label} schedule`,
      cta: "What's on today?",
      prompt: `What ${input.league.label} games are on today?`,
      view: "analyze",
    };
  }
  if (input.routeKind === "home" && input.featured) {
    const { matchup, team, league, tradable } = input.featured;
    return tradable
      ? {
          label: matchup,
          cta: "Analyze this game",
          prompt: `Analyze the ${team} game`,
          view: "analyze",
        }
      : {
          label: matchup,
          cta: "About this game",
          prompt: `Tell me about the ${team} game (${league})`,
          view: "analyze",
        };
  }
  if ((input.routeKind === "profile" || input.routeKind === "asset") && input.authenticated) {
    return {
      label: "Your portfolio",
      cta: "Review my positions",
      prompt: "Review my positions and P&L",
      view: "agent",
    };
  }
  return null;
}

/**
 * Whether the offer is still shown. It is an opener: once a question has
 * been sent while this page's offer was on screen, the strip goes, so a
 * conversation about something else does not end with "On this page: …"
 * naming an unrelated game. It comes back when the page offers something
 * new (another game, another league, the portfolio).
 *
 * `askedWith` is the offer's label when the last question was sent: the
 * empty string when there was no offer, null before any question.
 */
export function contextShown(context: AskContext | null, askedWith: string | null): boolean {
  if (!context) return false;
  return askedWith !== context.label;
}

/** The one-time introduction beside the launcher: seen once per browser. */
export const ASK_INTRO_KEY = "mantua:ask-intro-seen";

export function introSeen(storage: Pick<Storage, "getItem"> | null): boolean {
  if (!storage) return true; // nowhere to remember it: do not show it every visit
  try {
    return storage.getItem(ASK_INTRO_KEY) === "1";
  } catch {
    return true;
  }
}

export function markIntroSeen(storage: Pick<Storage, "setItem"> | null): void {
  try {
    storage?.setItem(ASK_INTRO_KEY, "1");
  } catch {
    // Storage refused: the tooltip is simply dismissed for this visit.
  }
}
