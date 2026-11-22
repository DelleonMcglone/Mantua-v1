/**
 * Task 021 — section 4, evidence quality: the signal's approval and
 * segment (Task 011), its evidence flag (Task 008), the out-of-sample
 * record of this disagreement type (Task 009) and the main uncertainty
 * driver (Task 015). When the evidence is thin or missing, the text says
 * so plainly.
 */

import type { ThesisInput } from "./types.ts";
import { FORMATS, type Part, type Writer } from "./writer.ts";

const E = "detail.explanation";

/** Section 4: approval, segment, the record of this disagreement type and the main uncertainty driver. */
export function evidence(w: Writer, i: ThesisInput): void {
  w.row("evidence", "Signal", "facts.signal.source", "Task 011");
  w.row("evidence", "Approved", "facts.signal.approved", "Task 011");
  w.row("evidence", "Evidence flag", "facts.signal.evidence", "Task 008");
  w.row("evidence", "Segment", "detail.segment", "Task 011");
  w.row("evidence", "Record of this disagreement type, cases", `${E}.record.n`, "Task 009");
  w.row("evidence", "Record of this disagreement type", `${E}.record.judgement`, "Task 009");
  w.row("evidence", "Main uncertainty driver", "detail.payout.driver", "Task 015");
  w.row("evidence", "What would narrow the interval", "detail.payout.narrowing", "Task 015");
  const flag = (field: string, yes: string, no: string): Part => ({
    text: w.get(field) === true ? yes : no,
    field,
  });
  const seg: Part = {
    text: w.has("detail.segment") ? ` for the ${FORMATS.str(w.get("detail.segment"))} segment` : "",
    field: "detail.segment",
  };
  w.say(
    "evidence",
    w.t`Signal ${w.f("str", "facts.signal.source")} is ${flag("facts.signal.approved", "approved", "not approved")}${seg}; its evidence flag is ${flag("facts.signal.evidence", "true", "false")}.`,
  );
  const r = i.detail.explanation?.record;
  if (!i.detail.explanation)
    w.say(
      "evidence",
      w.t`No disagreement type is recorded, so there is no out-of-sample record: the evidence is thin.`,
      [E],
    );
  else if (!r)
    w.say(
      "evidence",
      w.t`This disagreement type has no out-of-sample record, so the evidence is thin.`,
      [`${E}.record`],
    );
  else if (r.judgement === "too few to judge")
    w.say(
      "evidence",
      w.t`This disagreement type has ${w.f("num", `${E}.record.n`)} out-of-sample cases, ${w.f("str", `${E}.record.judgement`)}: the evidence is thin.`,
    );
  else
    w.say(
      "evidence",
      w.t`This disagreement type has ${w.f("num", `${E}.record.n`)} out-of-sample cases: ${w.f("str", `${E}.record.judgement`)}.`,
    );
  if (w.has("detail.payout.driver"))
    w.say("evidence", w.t`The main uncertainty is ${w.f("str", "detail.payout.driver")}.`);
}
