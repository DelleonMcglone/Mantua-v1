/**
 * Task 032 — the faithfulness check, deterministic. Every number in an
 * answer (a price, probability, EV, size, dollar amount, count) and every
 * named fact (a call, a label, a team or player name) must come from a
 * tool result of the same turn. Identifiers, dates and list numbering are
 * not claims. An answer that fails is never shown as it is.
 *
 * How a number matches (F-3, 2026-12-23):
 *  - Its sign counts. A written minus needs a negative value and a plain
 *    or "+" number a positive one. An amount called a loss ("a loss of
 *    $42.50", "Loss: $42.50") needs a negative value, or one its own label
 *    calls a loss. Only a size with no direction of its own (a fee, a gap,
 *    "3 points below", the most a trade can lose) may come from either.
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
  plainText,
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
export const MAX_ANSWER_CHARS = 64_000;
/** No answer names this many people and teams; the rest fail without a search of the results. */
const MAX_NAMES = 200;

const CALLS = ["Actionable", "Investigate", "Wait", "Pass"];
const STOP = new Set(
  "The A An In On At Of For And But Or If With After Before During Mantua Mantua's Sunday Monday Tuesday Wednesday Thursday Friday Saturday Week NFL EV I You It This That These Those Here There Paper Live Yes No Not None Note Source Sources Table Market Model Polymarket UTC ET".split(
    " ",
  ),
);
const EPS = 1e-9;

const DATE =
  /\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?\b|(?<![\d:])(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?![\d:])/g;
const LIST_NUMBER = /^[ \t]*(?:[12]?\d|30)[.)][ \t]/gm;
const TOKEN = /[\w.-]+/g;
const isIdentifier = (t: string) =>
  /[A-Za-z]/.test(t)
    ? t.includes("_") || t.includes("tok-") || /(?:^|[^A-Za-z0-9])[A-Z]{1,2}-[0-9a-f]{4,}/.test(t)
    : /^\d{4}_\d{2}$/.test(t);

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\\.?";
const MONTH_DAY = new RegExp(`\\b${MONTH} (\\d{1,2})(?:, (\\d{4}))?\\b`, "gi");
const DAY_MONTH = new RegExp(`\\b(\\d{1,2}) ${MONTH}(?: (\\d{4}))?(?![\\w])`, "gi");
const SLASH_DATE = /(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![\d/])/g;
const WEEK = /\bweek (\d{1,2})\b/gi;
const COUNTED = /^ (?:contracts?|trades?|games?|shares?|orders?|events?|positions?|dollars?)\b/i;

const SCALE: Readonly<Partial<Record<string, number>>> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mm: 1e6,
  mil: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
  t: 1e12,
  trillion: 1e12,
};
const SUFFIX =
  /^(?:(k|mm|bn|b|m|t|x|×)(?![\p{L}\p{N}_])|(?:[ \t]{0,8}|-)(thousand|million|billion|trillion|mil)\b|e([+-]?\d{1,2})\b)/iu;
/** Letters that make a whole number a name or an hour: "49ers", "1st", "5pm". */
const NOT_AMOUNT = /^(?:ers|st|nd|rd|th|s|am|pm)(?![\p{L}\p{N}_])/iu;

/** How a claim's sign must agree with the value it comes from. */
type Says = Sign | "loss" | "either";

// ── What the words around an amount say about its sign ──────────────────────

const LOSS =
  "loss|losses|lost|loses?|losing|down|fell|fallen|dropped|declined|slipped|shrank|deficit|negative";
const GAIN =
  "gain|gains|gained|profits?|up|rose|made|makes?|earn(?:s|ed)?|returns?|returned|pays?|receives?|wins?|won|positive";
const DIRECTION = new RegExp(`\\b(?:(${LOSS})|(${GAIN}))\\b`, "gi");
/** After a loss word: the amount is a limit, a chance or a level, not the loss. */
const LEVEL = /\b(?:limits?|caps?|thresholds?|budgets?|to|from|at|than|between)\b/i;
/** Before a loss word: it is denied, or it is the chance or the name of an order. */
const DENIED =
  /\b(?:not|no|never|without|isn't|wasn't|chances?|odds|probability|risk|stop|break|breaks|breaking|broke|broken|touch|shut|breakdown)(?: (?:a|an|any|of|the|it|them|this|paper|net))*[ -]$/i;
/** A loss that has not happened is a size: the most a trade can lose. */
const POSSIBLE = /\b(?:max|maximum|most|worst|largest|can|could|would|may|might|potential|if)\b/i;
/** Sizes with no direction: a fee, a drawdown, a gap. Not "P&L after fees". */
const SIZE =
  /(?<!\b(?:after|before|of|including|excluding|less|with|plus|minus) (?:the |all |any )?)\b(?:fees?|costs?|drawdown|gap|difference|slippage)\b[^\d]{0,24}$/i;
const SIGNED = /\b(?:P&L|PnL|EV|results?|value|equity|edge)\b/i;
/** "exceeds it by 4¢", "gave back $4", "luck cost $8". */
const BY =
  /\b(?:exceed(?:s|ed)?|(?:over|under)(?:priced|valued)|favou?red|lower|higher|below|above|ahead|behind|short|off|differs?|trails?|leads?|reduc\w+|decreas\w+|cut|shrank|slipped)(?: [\w'’.-]+){0,5} by $|\b(?:cost|paid|took|gave back|hit)(?: (?:you|us|it|about|the account))? $/i;
const AFTER_LOSS =
  /^ (?:(?:paper|net|realized|unrealized) ){0,2}(?:loss|losses|down|deficit|in the red)\b(?! (?:limit|cap|threshold|budget|to|from))/i;
const AFTER_SIZE =
  /^ (?:points? )?(?:below|under|lower|higher|above|less|more|behind|ahead|short|worse|better|cheaper|off|away|apart|in (?:fees|costs|slippage)|of (?:fees|costs|slippage|drawdown))\b/i;

/** The words that govern an amount: its own clause, or in a table its cell and the one before. */
function clauseBefore(body: string, start: number): string {
  const line =
    body
      .slice(Math.max(0, start - 96), start)
      .split("\n")
      .at(-1) ?? "";
  const cells = line.split("|");
  if (cells.length > 1) return `${cells.at(-2)?.trim() ?? ""} ${(cells.at(-1) ?? "").trimStart()}`;
  return line.split(/[.;!?] |, |\(| (?:and|but|while|though|so) /i).at(-1) ?? "";
}

/**
 * @param amount false for a plain count, which has no direction ("10 contracts")
 * @returns what the text says about the sign of the number at `start`
 */
function says(body: string, start: number, end: number, amount: boolean): Says {
  const line = body.slice(Math.max(0, start - 8), start);
  if (/(?:±|\+\/-)\s?$/.test(line)) return "either";
  const clause = clauseBefore(body, start);
  if (/\b(?:minus|negative) $/i.test(clause)) return "negative";
  if (!amount) return "positive";
  const next = body.slice(end, end + 32);
  // "- $4", "| ($4) |", "is ($4)": a spaced minus and accounting brackets.
  if (/[^\s\d%¢][ |] ?- $/.test(line)) return "negative";
  const bracketed = body.charAt(start - 1) === "(" && next.startsWith(")");
  if (bracketed) return /(?:\bis|\bwas|:|\|)\s?\($/.test(line) ? "negative" : "either";
  if (AFTER_LOSS.test(next)) return POSSIBLE.test(clause) ? "either" : "loss";
  if (AFTER_SIZE.test(next) || BY.test(clause)) return "either";
  let last: RegExpExecArray | undefined;
  for (const w of clause.matchAll(DIRECTION)) last = w;
  if (last?.[1] !== undefined) {
    const upTo = clause.slice(0, last.index);
    const level = LEVEL.test(clause.slice(last.index + last[0].length));
    if (!level && !DENIED.test(upTo)) return POSSIBLE.test(clause) ? "either" : "loss";
    return "positive";
  }
  if (last === undefined && SIZE.test(clause) && !SIGNED.test(clause)) return "either";
  return "positive";
}

interface Form {
  size: number;
  tol: number;
  units: readonly Unit[];
}

/** The values a written number may stand for, with the tolerance its form allows. */
function forms(size: number, half: number, whole: boolean, unit: Unit): Form[] {
  // "$300" may be 299.9961: the same amount to the cent.
  const tol = whole ? (unit === "$" ? 0.005 : EPS * Math.max(1, size)) : half;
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

/** Checks every written number. @returns how many it checked */
function checkNumbers(body: string, e: Evidence, out: Unsupported[]): number {
  let checked = 0;
  // Digits of another script are not read as numbers, so they are not let through either.
  for (const m of body.matchAll(/(?![0-9])\p{Nd}+/gu)) {
    checked += 1;
    out.push({ text: m[0].slice(0, 24), kind: "number" });
  }
  for (const m of body.matchAll(NUMBER)) {
    const raw = m[0];
    const start = m.index;
    const { sign, dollar } = signAt(body, start);
    const prev = body.charAt(start - 1);
    if (/[\p{L}_]/u.test(prev)) continue;
    const rest = body.slice(start + raw.length, start + raw.length + 24);
    const found = SUFFIX.exec(rest);
    // "90m" is minutes; "$3m" and "3M" are millions.
    const suffix = found?.[1] === "m" && !dollar && !raw.includes(".") ? null : found;
    const unitText = suffix ? "" : (UNIT.exec(rest)?.[0] ?? "");
    const whole = !raw.includes(".");
    const unit: Unit = dollar ? "$" : unitOf(unitText.replace(/^[ \t-]+/, ""));
    const plain = whole && !dollar && unit === "" && !suffix;
    if (plain) {
      if (NOT_AMOUNT.test(rest)) continue;
      // "Task-9", "24-hour": a whole number joined to a word names a thing.
      if (prev === "-" && /\p{L}/u.test(body.charAt(start - 2))) continue;
      if (/^-\p{L}/u.test(rest)) continue;
    }
    const end = start + raw.length + (suffix?.[0].length ?? unitText.length);
    checked += 1;
    const digits = raw.replace(/,/g, "");
    if (whole && digits.length >= ID_DIGITS) {
      if (!e.ids.has(digits)) out.push({ text: raw, kind: "number" });
      continue;
    }
    if (plain && /^(?:19|20)\d{2}$/.test(raw) && e.years.has(raw) && !COUNTED.test(rest)) continue;
    const by =
      (SCALE[(suffix?.[1] ?? suffix?.[2] ?? "").toLowerCase()] ?? 1) *
      10 ** Number(suffix?.[3] ?? 0);
    const size = Number(digits) * by;
    const decimals = whole ? 0 : raw.length - raw.indexOf(".") - 1;
    const half = (0.5 * 10 ** -decimals + EPS) * by;
    const from = start - (sign === 0 ? 0 : 1) - (dollar ? 1 : 0);
    const say =
      sign < 0
        ? "negative"
        : sign > 0
          ? "positive"
          : says(body, from, end, !(whole && unit === ""));
    // A rounded thousand or million is still within five percent of the value.
    const tol = by === 1 ? half : Math.min(half, size * 0.05);
    if (forms(size, tol, whole && by === 1, unit).some((f) => supported(e, f, say))) continue;
    out.push({ text: body.slice(from, end).trim(), kind: "number" });
  }
  return checked;
}

/** Takes identifiers out, but not one a unit follows ("edge_70%"): that is a number. */
const dropIdentifier = (t: string, at: number, all: string): string =>
  !isIdentifier(t) ? t : /[%¢]/.test(all.charAt(at + t.length)) ? t.replace(/_/g, " ") : " ";

/** Underscores that set text in italics, not ones inside a name. */
const dropEmphasis = (run: string, at: number, all: string): string =>
  /[A-Za-z0-9]/.test(all.charAt(at - 1)) && /[A-Za-z0-9]/.test(all.charAt(at + run.length))
    ? run
    : "";

/** The answer with what is not a claim taken out: identifiers, dates, times, list numbers. */
function claimsOf(plain: string, e: Evidence): string {
  const dated = (whole: string, month: number, day: string, year?: string): string => {
    const md = `${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
    return e.dates.has(year ? `${year}-${md}` : md) ? " " : whole;
  };
  const month = (name: string) => MONTHS.indexOf(name.toLowerCase()) + 1;
  return plain
    .replace(/[*`]/g, "")
    .replace(/_+/g, dropEmphasis)
    .replace(LIST_NUMBER, " ")
    .replace(DATE, " ")
    .replace(TOKEN, dropIdentifier)
    .replace(MONTH_DAY, (w, m: string, d: string, y?: string) => dated(w, month(m), d, y))
    .replace(DAY_MONTH, (w, d: string, m: string, y?: string) => dated(w, month(m), d, y))
    .replace(SLASH_DATE, (w, m: string, d: string, y: string) => dated(w, Number(m), d, y))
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
  const plain = plainText(answer);
  const body = plain.replace(TOKEN, dropIdentifier);
  const unsupported: Unsupported[] = [];
  let checked = checkNumbers(claimsOf(plain, e), e, unsupported);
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
    if (found === undefined)
      known.set(label, (found = known.size < MAX_NAMES && e.text.includes(label.toLowerCase())));
    if (!found) unsupported.push({ text: label, kind: "name" });
  }
  return { ok: unsupported.length === 0, checked, unsupported };
}
