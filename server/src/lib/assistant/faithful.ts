/**
 * Task 032 — the faithfulness check, deterministic. Every number in an
 * answer (a price, probability, EV, size, dollar amount, count) and every
 * named fact (a call, a label, a team or player name) must come from a
 * tool result of the same turn. Identifiers, dates and list numbering are
 * not claims. An answer that fails is never shown as it is.
 *
 * How a number matches (F-3, 2026-12-23):
 *  - Its sign counts. A written minus needs a negative value and a plain
 *    or "+" number a positive one. A negative value may be written without
 *    its minus only beside a word that says so ("a loss of $42.50"), and
 *    that word needs a negative value, or a value labelled as a loss.
 *  - A whole number (a count, "$600") matches that number exactly. A
 *    decimal matches within the precision it is written to, and so do
 *    percentages and cents (62% is 0.6231; 42¢ is 0.42).
 *  - The day of a date, the week of a game id and the digits of an id are
 *    not counts.
 *
 * What it does not prove: that the number is said about the right thing.
 * A pass means the value is in the results, not that the sentence is true.
 */

import {
  evidenceIn,
  type Evidence,
  ID_DIGITS,
  NUMBER,
  type Sign,
  signAt,
  UNIT,
  type Unit,
  unitOf,
} from "./faithful-evidence.ts";

export interface Unsupported {
  text: string;
  kind: "number" | "name" | "call";
}
export interface Faithfulness {
  ok: boolean;
  checked: number;
  unsupported: Unsupported[];
}

/** Longer than the model may write (`max_tokens` in request.ts); beyond it an answer fails unread. */
export const MAX_ANSWER_CHARS = 100_000;

const CALLS = ["Actionable", "Investigate", "Wait", "Pass"];
const STOP = new Set(
  "The A An In On At Of For And But Or If With After Before During Mantua Mantua's Sunday Monday Tuesday Wednesday Thursday Friday Saturday Week NFL EV I You It This That These Those Here There Paper Live Yes No Not None Note Source Sources Table Market Model Polymarket UTC ET".split(
    " ",
  ),
);
const EPS = 1e-9;

const DATE = /\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?\b|\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
const LIST_NUMBER = /^[ \t]*\d{1,3}[.)][ \t]/gm;
const TOKEN = /[\w.-]+/g;
const isIdentifier = (t: string) =>
  /[A-Za-z]/.test(t)
    ? t.includes("_") || t.includes("tok-") || /(?:^|[^A-Za-z0-9])[A-Z]{1,2}-[0-9a-f]{4,}/.test(t)
    : /^\d{4}_\d{2}$/.test(t);

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH_DAY =
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\.? (\d{1,2})(?:, (\d{4}))?\b/gi;
const WEEK = /\bweek (\d{1,2})\b/gi;

const LOSS = "loss(?:es)?|lost|loses?|losing|down|fell|dropped|declined";
/** A loss word that speaks of the number right after it, with only small words between. */
const LOSS_BEFORE = new RegExp(`\\b(?:${LOSS})\\b([^.;:,|()\\n\\d]{0,24})$`, "i");
const LOSS_AFTER = /^ (?:(?:paper|net|realized|unrealized) ){0,2}loss(?:es)?\b(.{0,16})/i;
/** Words that make "loss … 5" about something else: a limit, a chance, a level reached. */
const NOT_THE_LOSS =
  /\b(?:limits?|caps?|thresholds?|budgets?|probabilit\w*|chances?|odds|streaks?|to|from|at|than|between|or|gains?|profits?|ups?|wins?|won)\b/i;
/** Words near a number that let a negative value be written without its minus. */
const DIRECTION =
  /\b(?:(loss\w*|lost|loses?|losing|down|downside|drawdown|fell|falls?|fallen|drop\w*|declin\w*|decreas\w*|below|under|lower|less|behind|short|worse|negative|cheaper|reduc\w*)|(gain\w*|profit\w*|up|rose|above|higher|ahead|positive|won))\b/gi;
const SCALE: Readonly<Partial<Record<string, number>>> = {
  k: 1e3,
  thousand: 1e3,
  M: 1e6,
  million: 1e6,
  bn: 1e9,
  billion: 1e9,
};
const SUFFIX = /^(?:(k|M|bn|x)|[ \t](thousand|million|billion))\b|^e([+-]?\d{1,2})\b/;

/** How a claim's sign must agree with the value it comes from. */
type Says = Sign | "loss" | "either";

function says(body: string, start: number, end: number, written: -1 | 0 | 1): Says {
  if (written !== 0) return written < 0 ? "negative" : "positive";
  const line = body.slice(Math.max(0, start - 64), start).replace(/[$]$/, "");
  if (/(?:±|\+\/[-−])\s?$/.test(line)) return "either";
  const clause = line.slice(Math.max(line.lastIndexOf("\n"), line.search(/[.;][ \n][^.;]*$/)) + 1);
  if (/\b(?:minus|negative) $/i.test(clause)) return "negative";
  const next = body.slice(end, end + 48);
  const before = LOSS_BEFORE.exec(clause);
  const after = LOSS_AFTER.exec(next);
  if (before && !NOT_THE_LOSS.test(before[1])) return "loss";
  if (after && !NOT_THE_LOSS.test(after[1])) return "loss";
  let nearest: Says = "positive";
  for (const w of clause.matchAll(DIRECTION)) nearest = w[1] ? "either" : "positive";
  const follows = /^[^.;,|\n]{0,24}/.exec(next)?.[0] ?? "";
  for (const w of follows.matchAll(DIRECTION)) if (w[1]) nearest = "either";
  return nearest;
}

interface Form {
  size: number;
  tol: number;
  units: readonly Unit[];
}

/** The values a written number may stand for, with the tolerance its form allows. */
function forms(size: number, half: number, whole: boolean, unit: Unit): Form[] {
  const tol = whole ? EPS * Math.max(1, size) : half;
  const scaled = (by: number): Form => ({ size: size / by, tol: half / by, units: ["", "$"] });
  if (unit === "%") return [scaled(100), { size, tol: half, units: ["%"] }];
  if (unit === "¢") return [scaled(100), { size, tol: half, units: ["¢"] }];
  if (unit === "bps") return [scaled(10_000), { size, tol: half, units: ["bps"] }];
  if (unit === "points") return [scaled(100), { size, tol, units: ["", "points"] }];
  if (unit === "$") return [{ size, tol, units: ["", "$"] }];
  return [{ size, tol, units: ["", "$", "%", "¢", "points", "bps"] }];
}

function supported(e: Evidence, form: Form, say: Says): boolean {
  const has = (sign: Sign, lossOnly = false) =>
    form.units.some((u) => e.has(form.size, form.tol, u, sign, lossOnly));
  if (has("zero")) return true;
  if (say === "either") return has("positive") || has("negative");
  if (say === "loss") return has("negative") || has("positive", true);
  return has(say);
}

/** Checks each written number once; the same words in the same setting are not looked up again. */
function checkNumbers(body: string, e: Evidence, out: Unsupported[]): number {
  let checked = 0;
  for (const m of body.matchAll(NUMBER)) {
    const raw = m[0];
    const start = m.index;
    let end = start + raw.length;
    const { sign, dollar } = signAt(body, start);
    const prev = body.charAt(start - 1);
    if (/[\p{L}_]/u.test(prev)) continue;
    const rest = body.slice(end, end + 24);
    const suffix = SUFFIX.exec(rest);
    if (!suffix && /^[\p{L}_]/u.test(rest) && !UNIT.test(rest)) continue; // "49ers", "1st"
    const unitText = suffix ? "" : (UNIT.exec(rest)?.[0] ?? "");
    const whole = !raw.includes(".");
    const unit: Unit = dollar ? "$" : unitOf(unitText.trim());
    // "Task-9", "24-hour": a plain whole number joined to a word names a thing.
    if (whole && !dollar && unit === "" && !suffix) {
      if (/[-−]/.test(prev) && /\p{L}/u.test(body.charAt(start - 2))) continue;
      if (/^-\p{L}/u.test(rest)) continue;
    }
    end += suffix?.[0].length ?? unitText.length;
    checked += 1;
    const digits = raw.replace(/,/g, "");
    if (whole && digits.length >= ID_DIGITS) {
      if (!e.ids.has(digits)) out.push({ text: raw, kind: "number" });
      continue;
    }
    if (whole && unit === "" && /^(?:19|20)\d{2}$/.test(raw) && e.years.has(raw)) continue;
    const by = (SCALE[suffix?.[1] ?? suffix?.[2] ?? ""] ?? 1) * 10 ** Number(suffix?.[3] ?? 0);
    const decimals = whole ? 0 : raw.length - raw.indexOf(".") - 1;
    const half = (0.5 * 10 ** -decimals + EPS) * by;
    const exact = whole && by === 1;
    const say = says(body, start - (sign === 0 ? 0 : 1), end, sign);
    if (forms(Number(digits) * by, half, exact, unit).some((f) => supported(e, f, say))) continue;
    const from = start - (sign === 0 ? 0 : 1) - (dollar ? 1 : 0);
    out.push({ text: body.slice(from, end).trim(), kind: "number" });
  }
  return checked;
}

/** One form for every digit and space, with nothing invisible between them. */
const plainText = (answer: string): string =>
  answer.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "");

const dropIdentifier = (t: string): string => (isIdentifier(t) ? " " : t);

/** The answer with what is not a claim taken out: identifiers, dates, times, list numbers. */
function claimsOf(answer: string, e: Evidence): string {
  return plainText(answer)
    .replace(/[*`]/g, "")
    .replace(/(?<![A-Za-z0-9_])_+|_+(?![A-Za-z0-9_])/g, "")
    .replace(LIST_NUMBER, " ")
    .replace(DATE, " ")
    .replace(TOKEN, dropIdentifier)
    .replace(MONTH_DAY, (whole, month: string, day: string, year?: string) => {
      const md = `${String(MONTHS.indexOf(month.toLowerCase()) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
      return e.dates.has(year ? `${year}-${md}` : md) ? " " : whole;
    })
    .replace(WEEK, (whole, w: string) => (e.weeks.has(Number(w)) ? " " : whole));
}

/**
 * @param answer the assistant's text
 * @param results this turn's tool results
 * @returns what the answer states that no tool result holds
 */
export function checkFaithfulness(answer: string, results: readonly unknown[]): Faithfulness {
  if (answer.length > MAX_ANSWER_CHARS)
    return {
      ok: false,
      checked: 0,
      unsupported: [{ text: "the answer is too long to check", kind: "number" }],
    };
  const e = evidenceIn(results);
  // Names keep their bold marks, which end a name; numbers are read through them.
  const body = plainText(answer).replace(TOKEN, dropIdentifier);
  const unsupported: Unsupported[] = [];
  let checked = checkNumbers(claimsOf(answer, e), e, unsupported);
  for (const call of CALLS)
    if (new RegExp(`\\b${call}\\b`).test(body)) {
      checked += 1;
      if (!e.text.includes(call.toLowerCase())) unsupported.push({ text: call, kind: "call" });
    }
  const known = new Map<string, boolean>();
  for (const name of body.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z.'’-]+)+\b/g) ?? []) {
    const words = name.split(/\s+/).filter((w) => !STOP.has(w) && !CALLS.includes(w));
    if (words.length < 2) continue;
    checked += 1;
    const label = words.join(" ");
    let found = known.get(label);
    if (found === undefined) known.set(label, (found = e.text.includes(label.toLowerCase())));
    if (!found) unsupported.push({ text: label, kind: "name" });
  }
  return { ok: unsupported.length === 0, checked, unsupported };
}
