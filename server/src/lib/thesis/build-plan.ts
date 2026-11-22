/**
 * Task 021 — sections 6 to 9: execution, risks and invalidation,
 * catalysts and timing, and the plan. For a Wait or an Investigate,
 * execution and plan say what must happen first instead of giving a size.
 */

import type { ThesisInput } from "./types.ts";
import type { Writer } from "./writer.ts";

const A = "assessment.actionable";

/** Section 6: price, size and its binding limit, liquidity and capacity, the venue. */
export function execution(w: Writer, i: ThesisInput): void {
  w.row("execution", "Venue", "facts.venue", "Task 016");
  w.row("execution", "Liquidity", "facts.liquidity.label", "Task 017");
  w.row("execution", "Conservative capacity, contracts", "detail.conservativeCapacity", "Task 017");
  if (i.assessment.call === "Actionable" && i.assessment.actionable) {
    w.row("execution", "Recommended contracts", `${A}.contracts`, "Task 018");
    w.row("execution", "Recommended dollars", `${A}.dollars`, "Task 018");
    w.row("execution", "Binding limit", "facts.size.bindingLimit", "Task 018");
    w.say(
      "execution",
      w.t`Size: ${w.f("num", `${A}.contracts`)} contracts (${w.f("usd", `${A}.dollars`)}), ${w.f("str", "facts.size.bindingLimit")}.`,
    );
  } else if (i.assessment.wait) {
    w.row("execution", "Waiting for", "assessment.wait.trigger", "Task 020");
    w.say(
      "execution",
      w.t`No size applies yet. Waiting for: ${w.f("str", "assessment.wait.trigger")} (${w.f("time", "assessment.wait.at")}).`,
    );
  } else {
    w.row("execution", "To check first", "assessment.toCheck", "Task 020");
    w.say(
      "execution",
      w.t`No size applies yet. A person first checks ${w.f("str", "assessment.toCheck")}.`,
    );
  }
  if (w.has("detail.conservativeCapacity"))
    w.say(
      "execution",
      w.t`Liquidity is ${w.f("str", "facts.liquidity.label")}; conservative capacity is ${w.f("num", "detail.conservativeCapacity")} contracts on ${w.f("str", "facts.venue")}, the one venue priced.`,
    );
}

/** Section 7: what flips the decision, what ends the call, and the contract's rule risks. */
export function risks(w: Writer, i: ThesisInput): void {
  w.row("risks", "Robustness", "facts.robustness.label", "Task 019");
  w.row("risks", "Robustness, why", "facts.robustness.why", "Task 019");
  i.facts.robustness.flips.forEach((f, k) => {
    w.row(
      "risks",
      `Scenario that flips it (${f.kind})`,
      `facts.robustness.flips.${String(k)}.scenario`,
      "Task 019",
    );
  });
  if (i.facts.robustness.label === "robust")
    w.say("risks", w.t`Robustness is ${w.f("str", "facts.robustness.label")}.`, [
      "facts.robustness.why",
    ]);
  else
    w.say(
      "risks",
      w.t`Robustness is ${w.f("str", "facts.robustness.label")}: ${w.f("str", "facts.robustness.why")}.`,
    );
  if (i.assessment.actionable) {
    w.row("risks", "Stops being actionable if", `${A}.invalidatedIf`, "Task 020");
    w.say(
      "risks",
      w.t`It stops being actionable if ${w.f("str", `${A}.invalidatedIf.0`)}, or on another listed condition.`,
      [`${A}.invalidatedIf`],
    );
  }
  const outcomes = i.detail.scenarios.flatMap((s, k) => {
    if (s.kind !== "contract") return [];
    const p = `detail.scenarios.${String(k)}`;
    w.row("risks", `${s.id}: result`, `${p}.pnlUsd`, "Tasks 013 and 019");
    w.row("risks", `${s.id}: rule`, `${p}.rule`, "Task 013");
    return s.pnlUsd === null
      ? []
      : [w.t`under ${w.f("str", `${p}.id`)} the result is ${w.f("usd", `${p}.pnlUsd`)}`];
  });
  if (outcomes.length > 0) {
    const list = w.join(outcomes);
    w.say("risks", { text: `By the contract's rules, ${list.text}`, fields: list.fields });
  }
}

/** Section 8: information due before kickoff and when liquidity is usually best. */
export function catalysts(w: Writer, i: ThesisInput): void {
  i.facts.pending.forEach((_, k) => {
    w.row("catalysts", "Information due", `facts.pending.${String(k)}.what`, "Tasks 015 and 019");
    w.row("catalysts", "Due at", `facts.pending.${String(k)}.at`, "Task 017");
  });
  w.row("catalysts", "Liquidity usually best", "facts.liquidity.bestWindow", "Task 017");
  if (i.facts.pending.length === 0)
    w.say("catalysts", w.t`Nothing is scheduled before kickoff.`, ["facts.pending"]);
  i.facts.pending.slice(0, 2).forEach((p, k) => {
    const q = `facts.pending.${String(k)}`;
    const flip = {
      text: p.wouldFlip ? " and would flip the decision" : "",
      field: `${q}.wouldFlip`,
    };
    w.say("catalysts", w.t`${w.f("str", `${q}.what`)} is due at ${w.f("time", `${q}.at`)}${flip}.`);
  });
  if (w.has("facts.liquidity.bestWindow"))
    w.say(
      "catalysts",
      w.t`Liquidity is usually best in the ${w.f("str", "facts.liquidity.bestWindow")} window before kickoff.`,
    );
}

/** Section 9: hold to settlement by default, and when to re-assess. */
export function plan(w: Writer, i: ThesisInput): void {
  if (i.assessment.actionable) {
    w.row("plan", "Default", "assessment.call", "Task 020");
    w.row("plan", "Re-assess if", `${A}.invalidatedIf`, "Task 020");
    w.say(
      "plan",
      w.t`Hold to settlement by default; re-assess on an invalidation condition, a status change or new information.`,
      ["assessment.call", `${A}.invalidatedIf`],
    );
  } else if (i.assessment.wait) {
    w.row("plan", "Becomes actionable if", "assessment.wait.actionableIf", "Task 020");
    w.row("plan", "Becomes a pass if", "assessment.wait.passIf", "Task 020");
    w.say(
      "plan",
      w.t`Nothing is held yet. It becomes actionable if ${w.f("str", "assessment.wait.actionableIf")}; a pass if ${w.f("str", "assessment.wait.passIf")}.`,
    );
  } else {
    w.row("plan", "To check first", "assessment.toCheck", "Task 020");
    w.say("plan", w.t`Nothing is held yet. It is assessed again once the listed checks are done.`, [
      "assessment.toCheck",
    ]);
  }
}
