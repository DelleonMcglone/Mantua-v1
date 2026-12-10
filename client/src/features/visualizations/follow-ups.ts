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
 */
import { isTeamName } from "./nfl-teams.ts";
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

/** "<away> at <home>", when both are team names. */
function matchup(away: string, home: string): string | null {
  const a = safeName(away);
  const h = safeName(home);
  return a && h ? `${a} at ${h}` : null;
}

/**
 * @param viz one visualization of the turn
 * @returns the prompts that chart offers, most useful first
 */
export function followUpsFor(viz: Visualization): FollowUp[] {
  switch (viz.kind) {
    case "matchup_probability": {
      const game = matchup(viz.away, viz.home);
      if (!game) return [];
      return [
        up("How has the line moved?", `How has the line moved for ${game}?`),
        up("Compare on Polymarket and Kalshi", `Compare ${game} on Polymarket and Kalshi`),
      ];
    }
    case "team_comparison": {
      const left = safeName(viz.left);
      const right = safeName(viz.right);
      if (!left || !right) return [];
      return [
        up(
          "Both teams against the market",
          `How have ${left} and ${right} done against the market this season?`,
        ),
      ];
    }
    case "divergence": {
      const top = safeName(viz.rows[0]?.outcome);
      return top ? [up(`Analyze ${top}`, `Analyze the ${top} game`)] : [];
    }
    case "venue_comparison":
      return [up("Which games have the widest gaps?", "Which games have the widest gaps today?")];
    case "probability_history": {
      const outcome = safeName(viz.outcome);
      return outcome
        ? [up(`Research ${outcome} further`, `Research the ${outcome} game further`)]
        : [];
    }
    case "live_game": {
      const game = matchup(viz.away, viz.home);
      if (!game || viz.state !== "in play") return [];
      return [up("Analyze this quarter", `Analyze the current quarter of ${game}`)];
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
    for (const f of followUpsFor(v)) {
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
