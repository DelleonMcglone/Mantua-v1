/**
 * Task 120 — the reader's question orders and reserves; it never invents,
 * and without a subject the turn is drawn exactly as before.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { analysisResult } from "./fixtures.ts";
import { MAX_OFF_TOPIC, MAX_PER_TURN, visualizationsForSteps } from "./visualization-registry.ts";
import type { StepLike } from "./visualization-types.ts";

const step = (id: string, tool: string, data: unknown): StepLike => ({
  id,
  tool,
  status: "ok",
  data,
});
/** An analysis of its own game; `away` renames a team so its record comparison is its own too. */
function analysis(n: number, away = "Dallas Cowboys"): StepLike {
  const base = analysisResult({ game: { providerEventId: `g${String(n)}` }, opponent: away });
  const snapshot = base["snapshot"] as Record<string, Record<string, unknown>>;
  return step(`s${String(n)}`, "mantua_analyze_market", {
    ...base,
    snapshot: { ...snapshot, away: { ...snapshot["away"], name: away } },
  });
}
const live = step("live", "get_live_game_state", {
  status: "ok",
  game: {
    providerEventId: "501",
    homeTeam: "Seattle Seahawks",
    awayTeam: "Dallas Cowboys",
    status: "in_progress",
    homeScore: 21,
    awayScore: 10,
  },
  score: { home: 21, away: 10 },
  period: 3,
  clock: "7:01",
  scoreAsOf: "2026-12-10T02:42:10.000Z",
});
const kinds = (m: ReadonlyMap<string, { kind: string }[]>, id: string) =>
  (m.get(id) ?? []).map((v) => v.kind);

void describe("visualizationsForSteps: the reader's question", () => {
  void it("draws what the question asked for first within its read", () => {
    const m = visualizationsForSteps([analysis(1)], "how has the line moved?");
    assert.deepEqual(kinds(m, "s1"), [
      "probability_history",
      "matchup_probability",
      "team_comparison",
      "ev_simulator",
    ]);
    assert.equal(m.get("s1")?.[0]?.asked, true);
    assert.equal(m.get("s1")?.[1]?.asked, undefined);
  });

  void it("a question with no subject changes nothing", () => {
    const plain = visualizationsForSteps([analysis(1)]);
    const vague = visualizationsForSteps([analysis(1)], "analyze the Eagles and Cowboys");
    assert.deepEqual(vague, plain);
    assert.equal(
      [...plain.values()].flat().some((v) => v.asked),
      false,
    );
  });

  void it("marks the calculator as asked for, so it opens", () => {
    const m = visualizationsForSteps([analysis(1)], "what is the expected value?");
    const calc = m.get("s1")?.find((v) => v.kind === "ev_simulator");
    assert.equal(calc?.asked, true);
    // Still every chart of the read: asking for one removes none.
    assert.equal(m.get("s1")?.length, 4);
  });

  void it("holds room in the turn for what was asked", () => {
    // Four analyses of different teams fill the turn before the live read lands.
    const steps = [0, 1, 2, 3].map((n) => analysis(n, `Away ${String(n)}`)).concat(live);
    const heavy = (q?: string) =>
      [...visualizationsForSteps(steps, q).values()]
        .flat()
        .filter((v) => v.kind !== "ev_simulator");
    // Unasked: the first six in arrival order, and the scoreboard does not fit.
    assert.equal(heavy().length, MAX_PER_TURN);
    assert.equal(
      heavy().some((v) => v.kind === "live_game"),
      false,
    );
    // Asked: the others stop at their share, and the scoreboard is drawn.
    const asked = heavy("what's the score?");
    assert.equal(asked.filter((v) => v.kind !== "live_game").length, MAX_OFF_TOPIC);
    assert.equal(asked.filter((v) => v.kind === "live_game").length, 1);
  });

  void it("never draws more than the turn's cap, whatever is asked", () => {
    const steps = Array.from({ length: 8 }, (_, n) => analysis(n, `Away ${String(n)}`));
    const heavy = [...visualizationsForSteps(steps, "chances and line movement").values()]
      .flat()
      .filter((v) => v.kind !== "ev_simulator");
    assert.equal(heavy.length, MAX_PER_TURN);
  });

  void it("a later read never changes an earlier read's charts", () => {
    const q = "how has the line moved?";
    const one = visualizationsForSteps([analysis(1)], q);
    const two = visualizationsForSteps([analysis(1), analysis(2)], q);
    assert.deepEqual(two.get("s1"), one.get("s1"));
  });
});
