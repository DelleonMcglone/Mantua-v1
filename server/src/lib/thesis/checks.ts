/**
 * Task 021 — the three checks every thesis must pass before it is kept.
 *
 *  - Faithful: every sentence names at least one field, and every number
 *    and time in it is a rendering of one of those fields' values.
 *  - Balanced: "The market's case" is present and not shorter, in words,
 *    than "Why Mantua differs".
 *  - Clean: no certainty or hype word and no instruction to trade.
 *
 * A thesis that fails any of them is not shipped.
 */

import type { Checks, Sentence, ThesisInput } from "./types.ts";
import { FORMATS, valueAt, type Value } from "./writer.ts";

const TIME = /\d{4}-\d\d-\d\dT\d\d:\d\dZ/g;
const NUMBER = /\d+(?:\.\d+)?/g;
/** Certainty and hype words, and instructions to trade. */
export const BANNED: readonly RegExp[] = [
  /\block\b/i,
  /\bguarantee[ds]?\b/i,
  /\bcan(?:'|’)?t lose\b/i,
  /\bcannot lose\b/i,
  /\bfree money\b/i,
  /\bmust (?:bet|buy|trade)\b/i,
  /\bsure thing\b/i,
  /\bno[- ]brainer\b/i,
  /\brisk[- ]free\b/i,
  /\bcertain(?:ly)? to\b/i,
  /\beasy money\b/i,
  /\b(?:you|we) should (?:buy|bet|trade|sell)\b/i,
  /\b(?:buy|bet|trade|sell) (?:now|this|it)\b/i,
  /\bplace (?:a|an|the|your) (?:bet|order|trade)\b/i,
];

/** Every way a field's value may appear in prose. */
function renderings(v: Value, out: Set<string>): void {
  if (typeof v === "number") {
    const a = Math.abs(v);
    for (const s of [String(a), (a * 100).toFixed(1), String(Math.round(a * 100))]) out.add(s);
    out.add(FORMATS.time(v));
  } else if (typeof v === "string") {
    for (const t of v.match(TIME) ?? []) out.add(t);
    for (const n of v.replace(TIME, " ").match(NUMBER) ?? []) out.add(n);
  } else if (Array.isArray(v)) for (const x of v) renderings(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) renderings(x, out);
}

/**
 * @param sentences the prose with its field mapping
 * @param input the structured input the fields point into
 * @returns the sentences that are not traceable, each with the reason
 */
export function unfaithful(sentences: readonly Sentence[], input: ThesisInput): string[] {
  const out: string[] = [];
  for (const s of sentences) {
    if (s.fields.length === 0) {
      out.push(`no field: ${s.text}`);
      continue;
    }
    const ok = new Set<string>();
    for (const f of s.fields) renderings(valueAt(input, f), ok);
    const tokens = [
      ...(s.text.match(TIME) ?? []),
      ...(s.text.replace(TIME, " ").match(NUMBER) ?? []),
    ];
    for (const t of tokens) if (!ok.has(t)) out.push(`"${t}" is in no mapped field: ${s.text}`);
  }
  return out;
}

const words = (sentences: readonly Sentence[], section: string): number =>
  sentences
    .filter((s) => s.section === section)
    .reduce((a, s) => a + s.text.split(/\s+/).filter(Boolean).length, 0);

/** @returns the word counts of the two cases and whether the market's is present and not shorter */
export function balance(sentences: readonly Sentence[]): Checks["balance"] {
  const marketWords = words(sentences, "market_case");
  const mantuaWords = words(sentences, "why_differs");
  return { marketWords, mantuaWords, ok: marketWords > 0 && marketWords >= mantuaWords };
}

/** @returns each banned word or instruction found in the text */
export function bannedIn(text: string): string[] {
  return BANNED.flatMap((re) => text.match(re)?.[0] ?? []);
}

/** All three checks. */
export function check(sentences: readonly Sentence[], input: ThesisInput): Checks {
  const u = unfaithful(sentences, input);
  const b = balance(sentences);
  const banned = bannedIn(sentences.map((s) => s.text).join(" "));
  return { unfaithful: u, balance: b, banned, ok: u.length === 0 && b.ok && banned.length === 0 };
}
