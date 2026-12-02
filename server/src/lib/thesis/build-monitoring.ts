/**
 * Task 021 — section 10, the monitoring checklist: the specific things to
 * watch before kickoff, each with the source that reports it and the
 * threshold that matters. It is a list, not prose. The later monitoring
 * task reads it.
 */

import type { ThesisInput, Watch } from "./types.ts";
import type { Writer } from "./writer.ts";

const A = "assessment.actionable";

/**
 * Section 10: what to watch before kickoff, each with a source and a threshold.
 * @returns the list the monitoring task reads
 */
export function monitoring(w: Writer, i: ThesisInput): Watch[] {
  const out: Watch[] = [];
  const add = (watch: string, threshold: string, source: string, field: string) => {
    out.push({ watch, threshold, source, field });
    w.row("monitoring", `${watch}: ${threshold}`, field, source);
  };
  const stop = i.assessment.actionable?.invalidatedIf.at(0);
  if (stop) add("Fill price", stop, "Tasks 019 and 020", `${A}.invalidatedIf.0`);
  add(
    "Market data",
    "the feed goes stale or a quality flag appears",
    "Task 012",
    "facts.data.stale",
  );
  add(
    "Contract rules",
    "a rule change not yet reviewed",
    "Task 013",
    "facts.spec.unreviewedChange",
  );
  add("Liquidity", "the label falls below adequate", "Task 017", "facts.liquidity.label");
  add("EV label", "no longer positive after costs", "Tasks 014–016", "facts.ev.label");
  i.facts.pending.forEach((p, k) => {
    add(
      p.what,
      `arrives at ${new Date(p.at).toISOString().slice(0, 16)}Z`,
      "Tasks 015 and 019",
      `facts.pending.${String(k)}.at`,
    );
  });
  i.facts.robustness.flips.forEach((f, k) => {
    add(
      `Scenario ${f.scenario}`,
      "it comes true",
      "Task 019",
      `facts.robustness.flips.${String(k)}.scenario`,
    );
  });
  return out;
}
