/**
 * Task 021 — sections 1 to 3: the headline, the view (payout probability
 * against the price, net EV after costs and the hurdle) and why Mantua
 * differs (Task 009's factor contributions). Rows and sentences are read
 * from fields.
 */

import type { ThesisInput } from "./types.ts";
import type { Writer } from "./writer.ts";

const E = "detail.explanation";

/** Section 1: contract, side, price and the call. */
export function headline(w: Writer): void {
  w.row("headline", "Contract", "detail.label", "Task 013");
  w.row("headline", "Side", "facts.side", "Task 020");
  w.row("headline", "Average fill price", "facts.price.average", "Tasks 012 and 017");
  w.row("headline", "Call", "assessment.call", "Task 020");
  w.row("headline", "Rules version", "assessment.rulesVersion", "Task 020");
  if (w.has("facts.price.average"))
    w.say(
      "headline",
      w.t`${w.f("str", "detail.label")} ${w.f("upper", "facts.side")} at ${w.f("cents", "facts.price.average")} — ${w.f("str", "assessment.call")}.`,
    );
  else
    w.say(
      "headline",
      w.t`${w.f("str", "detail.label")} ${w.f("upper", "facts.side")} — ${w.f("str", "assessment.call")}.`,
    );
}

/** Section 2: probability against price, and net EV after costs with the hurdle. */
export function view(w: Writer): void {
  w.row("view", "Payout probability", "detail.payout.probability", "Tasks 013 and 008");
  w.row("view", "Payout probability, low", "detail.payout.low", "Task 015");
  w.row("view", "Payout probability, high", "detail.payout.high", "Task 015");
  w.row("view", "Average fill price", "facts.price.average", "Tasks 012 and 017");
  w.row("view", "Price with costs", "facts.price.effective", "Task 016");
  w.row("view", "Net EV per contract, after costs", "facts.ev.netEvPerContract", "Tasks 014–016");
  w.row("view", "Net EV interval, low", "facts.ev.interval.0", "Task 015");
  w.row("view", "Net EV interval, high", "facts.ev.interval.1", "Task 015");
  w.row("view", "Net EV per dollar, after costs", "facts.ev.perDollar", "Tasks 014–016");
  w.row("view", "Your minimum per dollar", "facts.ev.minPerDollar", "Task 018");
  w.row("view", "Costs per contract (the hurdle)", "detail.hurdlePerContract", "Task 016");
  if (w.has("detail.payout") && w.has("facts.price.average"))
    w.say(
      "view",
      w.t`Mantua's payout probability is ${w.f("pct", "detail.payout.probability")} (interval ${w.f("pct", "detail.payout.low")} to ${w.f("pct", "detail.payout.high")}); the fill price is ${w.f("cents", "facts.price.average")}.`,
    );
  if (
    !w.has("facts.ev.netEvPerContract") ||
    !w.has("facts.ev.interval") ||
    !w.has("facts.ev.perDollar")
  )
    return;
  const net = w.t`After costs, net EV is ${w.f("num", "facts.ev.netEvPerContract")} per contract (interval ${w.f("num", "facts.ev.interval.0")} to ${w.f("num", "facts.ev.interval.1")}), ${w.f("num", "facts.ev.perDollar")} per dollar against your minimum of ${w.f("num", "facts.ev.minPerDollar")}`;
  w.say(
    "view",
    w.join(
      w.has("detail.hurdlePerContract")
        ? [net, w.t`costs take ${w.f("num", "detail.hurdlePerContract")} per contract`]
        : [net],
    ),
  );
}

/**
 * Section 3: Task 009's factor contributions and the disagreement type.
 * @param maxFactors how many factors the prose names (the rows keep all)
 */
export function whyDiffers(w: Writer, i: ThesisInput, maxFactors: number): void {
  const e = i.detail.explanation;
  if (!e) {
    w.row("why_differs", "Factor breakdown", E, "Task 009");
    w.say("why_differs", w.t`No factor breakdown is recorded for this probability.`, [E]);
    return;
  }
  w.row("why_differs", "Model", `${E}.model`, "Task 009");
  w.row("why_differs", "Gap to the market, points", `${E}.gapPoints`, "Task 009");
  w.row("why_differs", "Disagreement type", `${E}.category`, "Task 009");
  e.factors.forEach((f, k) => {
    w.row(
      "why_differs",
      `${f.factor}, model − market (log-odds)`,
      `${E}.factors.${String(k)}.diff`,
      "Task 009",
    );
  });
  if (e.gapPoints !== null && e.category !== null)
    w.say(
      "why_differs",
      w.t`Model ${w.f("str", `${E}.model`)} is ${w.f("signed", `${E}.gapPoints`)} points from the market, classed as ${w.f("str", `${E}.category`)}.`,
    );
  const named = e.factors.slice(0, maxFactors).map((_, k) => {
    const p = `${E}.factors.${String(k)}`;
    return w.t`${w.f("str", `${p}.factor`)} (${w.f("signed", `${p}.diff`)})`;
  });
  if (e.factors.length === 1)
    w.say(
      "why_differs",
      w.t`The whole difference rests on one factor: ${w.f("str", `${E}.factors.0.factor`)}, ${w.f("signed", `${E}.factors.0.diff`)} in log-odds.`,
    );
  else if (named.length > 0) {
    const list = w.join(named, ", ", " and ");
    w.say("why_differs", {
      text: `In log-odds, the largest factors are ${list.text}`,
      fields: list.fields,
    });
  }
}
