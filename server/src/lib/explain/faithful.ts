/**
 * Task 009 — the faithfulness check: every sentence of a summary must be
 * one of the templates, every slot in it must appear in the structured
 * explanation (a string it contains, or a number of it in the template's
 * format), and no sentence may recommend a trade. Returns what failed;
 * empty means fully traceable. Pure.
 */

import type { Explanation } from "./explain.ts";
import { ADVICE_SENTENCE, fmt, sentences, TEMPLATES, TRADE_WORDS } from "./templates.ts";

/** Every string and every number of the explanation, numbers in every summary format. */
function vocabulary(e: Explanation): Set<string> {
  const out = new Set<string>(["on", "off", "above", "below", "none"]);
  const walk = (v: unknown): void => {
    if (typeof v === "string") {
      out.add(v);
      for (const part of v.split(", ")) out.add(part);
    } else if (typeof v === "number") {
      for (const f of Object.values(fmt)) out.add(f(v));
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(e);
  for (const m of e.models) out.add(m.classification.labels.map((l) => l.category).join(", "));
  // only the explanation's own advice, as the closing sentence writes it
  out.add(ADVICE_SENTENCE[e.advice].slice(0, -1));
  return out;
}

/** @returns the sentences or slots that do not trace to the explanation */
export function untraceable(summary: string, e: Explanation): string[] {
  const vocab = vocabulary(e);
  const bad: string[] = [];
  for (const s of sentences(summary)) {
    if (TRADE_WORDS.test(s)) {
      bad.push(`trade language: ${s}`);
      continue;
    }
    const match = TEMPLATES.map((t) => t.exec(s)).find((m) => m !== null);
    if (!match) {
      bad.push(`not a template sentence: ${s}`);
      continue;
    }
    for (const slot of match.slice(1))
      if (!vocab.has(slot)) bad.push(`untraced value "${slot}" in: ${s}`);
  }
  return bad;
}
