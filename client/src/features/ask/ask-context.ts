import type { AskView } from "./ask-state.ts";

/**
 * What the page behind the assistant offers it: the game in view on a
 * market page, or the signed-in user's portfolio on the profile. Pure.
 * The offer is one button in the panel; nothing is sent until it is pressed,
 * and portfolio context is never offered signed out.
 */
export interface AskContextInput {
  routeKind: string;
  /** The game selected on a league's market page, if any. */
  game: { away: string; home: string } | null;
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
