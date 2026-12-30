/**
 * Task 120 — chart-specific follow-up prompts (specification §7).
 *
 * Each prompt is a fixed sentence around the team names the charts already
 * show, and is sent as the reader's own next question when they press it.
 * A name goes into a prompt only when it is exactly an NFL team's name
 * (nfl-teams.ts): a name is text from a feed, and a prompt is text the
 * model will read, so anything else offers no prompt. Nothing here is
 * written by the model, and no number is put into a prompt.
 *
 * A turn offers few prompts: at most two per chart and three in all, none
 * repeated, and never a question already asked in the thread. Pure.
 *
 * The text is sent as the reader's own words, which reach an AI model, and
 * a feed's data may not. So a prompt names a team only when the reader has
 * named it in the thread, and never says which team it plays.
 */
import { isNamedIn, isTeamName } from "./nfl-teams.ts";
import type { Visualization } from "./visualization-types.ts";

export interface FollowUp {
  /** The chip's words. */
  label: string;
  /** The question sent when the chip is pressed. */
  text: string;
}

export const MAX_FOLLOW_UPS_PER_CHART = 2;
export const MAX_FOLLOW_UPS_PER_TURN = 3;
const TO_WIN = / to win$/;

/** A team name that may go into a prompt, or null. "<team> to win" is its team. */
export function safeName(name: string | null | undefined): string | null {
  if (typeof name !== "string") return null;
  const team = name.replace(TO_WIN, "");
  return isTeamName(team) ? team : null;
}

const up = (label: string, text: string): FollowUp => ({ label, text });

/**
 * @param sides the game's teams, as a result names them
 * @param asked every question the reader has asked in the thread
 * @returns "the Bears game" for the side the reader named, or null when they named neither
 */
export function gameInOwnWords(
  sides: readonly (string | null | undefined)[],
  asked: readonly string[],
): string | null {
  const names = sides.map(safeName);
  if (names.some((n) => n === null)) return null;
  const own = names.find((n) => n !== null && isNamedIn(n, asked));
  return own ? `the ${own} game` : null;
}

/**
 * @param viz one visualization of the turn
 * @param asked every question the reader has asked in the thread
 * @returns the prompts that chart offers, most useful first
 */
export function followUpsFor(viz: Visualization, asked: readonly string[]): FollowUp[] {
  switch (viz.kind) {
    case "matchup_probability": {
      const game = gameInOwnWords([viz.away, viz.home], asked);
      if (!game) return [];
      return [
        up("How has the line moved?", `How has the line moved for ${game}?`),
        up("Compare on Polymarket and Kalshi", `Compare ${game} on Polymarket and Kalshi`),
      ];
    }
    case "team_comparison": {
      const left = safeName(viz.left);
      const right = safeName(viz.right);
      if (!left || !right || ![left, right].every((t) => isNamedIn(t, asked))) return [];
      return [
        up(
          "Both teams against the market",
          `How have ${left} and ${right} done against the market this season?`,
        ),
      ];
    }
    case "divergence": {
      const top = safeName(viz.rows[0]?.outcome);
      return top && isNamedIn(top, asked) ? [up(`Analyze ${top}`, `Analyze the ${top} game`)] : [];
    }
    case "venue_comparison":
      return [up("Which games have the widest gaps?", "Which games have the widest gaps today?")];
    case "probability_history": {
      const outcome = safeName(viz.outcome);
      return outcome && isNamedIn(outcome, asked)
        ? [up(`Research ${outcome} further`, `Research the ${outcome} game further`)]
        : [];
    }
    case "live_game": {
      const game = gameInOwnWords([viz.away, viz.home], asked);
      if (!game || viz.state !== "in play") return [];
      return [up("Show it by quarter", `Show ${game} by quarter`)];
    }
    case "ev_simulator":
      return [up("How accurate is Mantua?", "How accurate have Mantua's forecasts been?")];
    case "portfolio_exposure":
      return viz.simulated
        ? []
        : [up("How are my games going?", "How are the games in my portfolio going?")];
    case "calibration":
      return [up("Widest gaps today", "Which games is Mantua furthest from the line on today?")];
  }
}

const canonical = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * @param visuals the turn's visualizations by step, as the registry returns them
 * @param asked every question the reader has asked in the thread so far
 * @returns the turn's prompts, in the order they are offered
 */
export function turnFollowUps(
  visuals: ReadonlyMap<string, readonly Visualization[]>,
  asked: readonly string[],
): FollowUp[] {
  const all = [...visuals.values()].flat();
  // The charts the question asked for offer theirs first.
  const ordered = [...all.filter((v) => v.asked), ...all.filter((v) => !v.asked)];
  const used = new Set(asked.map(canonical));
  const out: FollowUp[] = [];
  for (const v of ordered) {
    let fromChart = 0;
    for (const f of followUpsFor(v, asked)) {
      if (out.length >= MAX_FOLLOW_UPS_PER_TURN) return out;
      if (fromChart >= MAX_FOLLOW_UPS_PER_CHART) break;
      const key = canonical(f.text);
      if (used.has(key)) continue;
      used.add(key);
      out.push(f);
      fromChart += 1;
    }
  }
  return out;
}
