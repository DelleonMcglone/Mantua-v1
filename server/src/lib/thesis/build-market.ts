/**
 * Task 021 — section 5, the market's case: the strongest reasons the
 * market may be right, from the same data. The market's own price, the
 * "market is right" and most-bearish-model scenarios (Task 019), the
 * information-timing flag and the factors as the market weighs them
 * (Task 009), an unfavourable record of this disagreement type, and how
 * small a price move removes the edge. The section is required: when a
 * scenario was not run, the reason is given instead.
 */

import type { ThesisInput } from "./types.ts";
import type { Writer } from "./writer.ts";

const E = "detail.explanation";
type Piece = ReturnType<Writer["t"]>;

function scenario(w: Writer, i: ThesisInput, id: string, lead: string): Piece | null {
  const k = i.detail.scenarios.findIndex((s) => s.id === id);
  const s = i.detail.skipped.findIndex((x) => x.id === id);
  if (k >= 0) {
    const p = `detail.scenarios.${String(k)}`;
    const said = { text: lead, field: `${p}.id` };
    w.row("market_case", `${lead}: EV label`, `${p}.label`, "Task 019");
    w.row("market_case", `${lead}: net EV per contract`, `${p}.netEvPerContract`, "Task 019");
    return w.has(`${p}.netEvPerContract`)
      ? w.t`${said} the EV label becomes ${w.f("str", `${p}.label`)} (net EV ${w.f("num", `${p}.netEvPerContract`)} per contract)`
      : w.t`${said} the EV label becomes ${w.f("str", `${p}.label`)}`;
  }
  if (s < 0) return null;
  const p = `detail.skipped.${String(s)}`;
  w.row("market_case", `${lead}: not run`, `${p}.reason`, "Task 019");
  return w.t`${{ text: lead, field: `${p}.id` }} could not be tested (${w.f("str", `${p}.reason`)})`;
}

/**
 * @param w the writer
 * @param i the thesis input
 * @param maxFactors how many factors the prose names, the same as in "Why Mantua differs"
 */
export function marketCase(w: Writer, i: ThesisInput, maxFactors: number): void {
  const e = i.detail.explanation;
  w.row("market_case", "Market mid", "facts.gap.marketMid", "Task 012");
  w.row(
    "market_case",
    "Market move after Mantua's inputs (log-odds)",
    `${E}.marketMove`,
    "Task 009",
  );
  if (w.has("facts.gap.marketMid"))
    w.say(
      "market_case",
      w.t`The market prices this at ${w.f("cents", "facts.gap.marketMid")}, and may be right.`,
    );
  const tested = [
    scenario(w, i, "market-is-right", "if the market is right"),
    scenario(w, i, "most-bearish-model", "under the most bearish eligible model"),
  ].filter((x): x is Piece => x !== null);
  if (tested.length > 0) w.say("market_case", w.join(tested));
  if (e?.marketMove !== null && e?.marketMove !== undefined)
    w.say(
      "market_case",
      w.t`The market moved ${w.f("signed", `${E}.marketMove`)} in log-odds after Mantua's inputs were read, so it may hold information Mantua lacks.`,
    );
  const weighed = (e?.factors ?? []).slice(0, Math.max(maxFactors, 1)).map((f, k) => {
    const p = `${E}.factors.${String(k)}`;
    w.row(
      "market_case",
      `${f.factor}, as the market weighs it (log-odds)`,
      `${p}.market`,
      "Task 009",
    );
    return w.t`${w.f("str", `${p}.factor`)} at ${w.f("signed", `${p}.market`)} where the model has ${w.f("signed", `${p}.model`)}`;
  });
  if (weighed.length > 0) {
    const list = w.join(weighed, "; ", " and ");
    w.say("market_case", {
      text: `In log-odds, the market weighs ${list.text}`,
      fields: list.fields,
    });
  }
  const j = e?.record?.judgement;
  if (j === "model lost to the market" || j === "market likely better informed")
    w.say(
      "market_case",
      w.t`On past cases of this disagreement type, the record reads: ${w.f("str", `${E}.record.judgement`)}.`,
    );
  if (w.has("facts.robustness.breakEvenPriceMoveCents")) {
    w.row(
      "market_case",
      "Price move that removes the edge, cents",
      "facts.robustness.breakEvenPriceMoveCents",
      "Task 019",
    );
    w.say(
      "market_case",
      w.t`A price ${w.f("num", "facts.robustness.breakEvenPriceMoveCents")} cents worse removes the edge.`,
    );
  }
}
