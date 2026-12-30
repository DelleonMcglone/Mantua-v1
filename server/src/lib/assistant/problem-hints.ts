/**
 * B4: why an answer was not shown, in words that quote nothing of it. Used
 * once something was not given to the model: what it wrote then may be a
 * guess at it, and a request to rewrite is text the rights gate does not
 * screen. The kind and the number of each problem are enough to mend them.
 */
import type { Faithfulness } from "./faithful.ts";

const KINDS = {
  number: "figure(s) that are in nothing you were given, examples included: leave them out",
  name: "name(s) in capitals that are in nothing you were given: write a card's or a column's name in lower case, and no person or team the user did not name",
  call: "of Mantua's call words (Actionable, Investigate, Wait, Pass), which you were not given: do not list them",
} as const;

/** @param rules `ruleProblems`' texts; what they quote is cut off */
export function problemHints(f: Faithfulness | null, rules: readonly string[]): string[] {
  const kinds = (Object.keys(KINDS) as (keyof typeof KINDS)[]).flatMap((k) => {
    const n = f?.unsupported.filter((u) => u.kind === k).length ?? 0;
    return n === 0 ? [] : [`${String(n)} ${KINDS[k]}`];
  });
  return [...kinds, ...rules.map((r) => r.replace(/: ".*$/s, ""))];
}
