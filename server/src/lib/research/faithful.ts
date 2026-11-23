/**
 * Task 030 — the faithfulness checks, deterministic. A claim is supported
 * by its excerpts when every name, number and status it states appears
 * in them. A summary sentence is supported by the findings it cites in
 * the same way, and may state no probability, price or EV of its own.
 * Both refuse hype, certainty language and any instruction to trade.
 */

import { statusClasses } from "./status.ts";

/** Hype, certainty and trading instructions. */
const BANNED: readonly RegExp[] = [
  /\b(definitely|certainly|guaranteed?|surely|no doubt|100%|lock|slam dunk|can't lose|sure thing)\b/i,
  /\b(huge|massive|blockbuster|bombshell|shocking|stunning|must[- ]see)\b/i,
  /\b(bet|wager|buy|sell|short|hammer|fade|tail|take the|back the|smash|load up|trade)\b/i,
];
/** A probability, price, odds or EV stated in words or numbers. */
const NUMBERS_OF_OUR_OWN: readonly RegExp[] = [
  /\d+(\.\d+)?\s*%/,
  /\b0?\.\d+\b/,
  /\b(probability|probabilities|chance|chances|likelihood|odds|expected value|\bev\b|edge|implied|favou?rite|underdog|moneyline|spread|cents?)\b/i,
  /[+-]\d{3}\b/,
];

/** @returns the banned phrases a text contains */
export function bannedIn(text: string): string[] {
  return BANNED.flatMap((r) => {
    const m = r.exec(text);
    return m ? [m[0]] : [];
  });
}

/** @returns the probability or price language a text contains */
export function ownNumbersIn(text: string): string[] {
  return NUMBERS_OF_OUR_OWN.flatMap((r) => {
    const m = r.exec(text);
    return m ? [m[0]] : [];
  });
}

const STOP = new Set(
  "The A An In On At Of For And But Or With After Before During Sunday Monday Tuesday Wednesday Thursday Friday Saturday Week NFL He His She Her They Their It Its This That These Those".split(
    " ",
  ),
);
const lc = (s: string): string => s.toLowerCase().replace(/[’']/g, "'");

/** Capitalized words after the first, minus common words: the names a text states. */
export function namesIn(text: string): string[] {
  const words = text.match(/[A-Z][A-Za-z.'’-]+/g) ?? [];
  return words.filter((w, i) => !STOP.has(w) && !(i === 0 && text.startsWith(w) && STOP.has(w)));
}

/** @returns the numbers a text states */
export const numbersIn = (text: string): string[] => text.match(/\d+(\.\d+)?/g) ?? [];

/**
 * @param text a claim or summary sentence
 * @param support the excerpts, or the cited findings' claims
 * @returns what the text states that the support does not
 */
export function unsupported(text: string, support: readonly string[]): string[] {
  const all = lc(support.join(" \n "));
  const problems: string[] = [];
  for (const n of namesIn(text))
    if (!all.includes(lc(n.replace(/[.'’]+$/, "")))) problems.push(`name "${n}"`);
  for (const n of numbersIn(text)) if (!all.includes(n)) problems.push(`number ${n}`);
  const supportClasses = statusClasses(support.join(" "));
  for (const c of statusClasses(text))
    if (!supportClasses.includes(c)) problems.push(`status "${c}"`);
  return problems;
}

/**
 * @param claim a finding's claim
 * @param excerpts its sources' excerpts
 * @returns why the claim is not faithful, or an empty list
 */
export function claimProblems(claim: string, excerpts: readonly string[]): string[] {
  return [
    ...unsupported(claim, excerpts),
    ...bannedIn(claim).map((b) => `banned language "${b}"`),
    ...ownNumbersIn(claim).map((b) => `probability or price language "${b}"`),
  ];
}

/**
 * @param sentence a summary or evidence sentence
 * @param cited the claims of the findings it cites
 * @returns why the sentence is not faithful, or an empty list
 */
export function sentenceProblems(sentence: string, cited: readonly string[]): string[] {
  if (cited.length === 0) return ["cites no finding"];
  return [
    ...unsupported(sentence, cited),
    ...bannedIn(sentence).map((b) => `banned language "${b}"`),
    ...ownNumbersIn(sentence).map((b) => `probability or price language "${b}"`),
  ];
}
