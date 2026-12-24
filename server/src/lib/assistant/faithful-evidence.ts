/**
 * The numbers this turn's tool results hold, for the faithfulness check:
 * each with its sign, its unit when it has one, and whether its own label
 * says it is the size of a loss ("maxLossUsd: 4.27"). Dates, game ids,
 * clock times, hashes and long contract ids are not amounts: a date is
 * kept as a date, so its day never supports a count.
 *
 * Every number lookup is a binary search and every pattern reads the text
 * once, so the cost grows with the size of the results, not its square.
 */

/** "" is a plain number: a JSON number, or one written with no unit. */
export type Unit = "" | "$" | "%" | "¢" | "points" | "bps";
export type Sign = "negative" | "positive" | "zero";

export interface Evidence {
  /** is there a value of this sign and unit whose size is within `tol` of `size`? */
  has(size: number, tol: number, unit: Unit, sign: Sign, lossSizeOnly?: boolean): boolean;
  /** `MM-DD` and `YYYY-MM-DD` of every date */
  dates: ReadonlySet<string>;
  years: ReadonlySet<string>;
  /** NFL weeks, from game ids */
  weeks: ReadonlySet<number>;
  /** contract ids and other digit runs too long to be amounts */
  ids: ReadonlySet<string>;
  /** every string, lower-cased */
  text: string;
}

export const ID_DIGITS = 16;
/** Deeper than any tool result; what lies below is not evidence. */
const MAX_DEPTH = 64;

/**
 * Takes a formatting mark out. Between a word and an amount it leaves a
 * space ("is**73%**"), or the amount would read as part of the word.
 */
export const dropMark = (mark: string, ...rest: unknown[]): string => {
  const all = String(rest.at(-1));
  const at = Number(rest.at(-2));
  return /\p{L}/u.test(all.charAt(at - 1)) && /[$\d.(-]/.test(all.charAt(at + mark.length))
    ? " "
    : "";
};

/**
 * One written form for text from either side: no invisible characters,
 * no Markdown escapes or HTML tags, one hyphen for every minus and hyphen
 * character, and "$" for "US$" and "USD".
 */
export function plainText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\p{Cf}\uFE00-\uFE0F]+/gu, dropMark)
    .replace(/&minus;/gi, "-")
    .replace(/<\/?(?:b|i|em|strong|u|s|span|br|su[bp]|p|code)\s?\/?>/gi, dropMark)
    .replace(/\\(?=[!-/:-@[-`{-~])/g, "")
    .replace(/[‐‑‒−﹣－➖]/gu, "-")
    .replace(/[~≈]/g, "")
    .replace(/\bUS\$|\bUSD ?(?=[\d.])/g, "$");
}

/** One written number. A comma groups thousands only. */
export const NUMBER = /(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?|\.\d+/g;
export const UNIT =
  /^(?:[ \t]{0,8}|-)(%|¢|bps?\b|basis points?\b|percentage points?\b|percent\b|per cent\b|pct\b|pp\b|points?\b|pts?\b|cents?\b|dollars?\b|USDC?\b)/i;
/** Whole words: "closed" and "breakdown" say nothing about a loss. */
const LOSS_WORD = /\b(?:loss|losses|lost|lose|drawdown|drop|decline)\b/i;
const LOSS_NEAR = /\b(?:loss|losses|lost|lose|losing|drawdown|down|fell|dropped|declined)\b/i;
/** The field that names a row, and the fields that hold what it names. */
const ROW_NAME = /^(?:limit|label|name|measure|kind|title)$/;
const ROW_VALUE = /\b(?:used|limit|value|amount|max)\b/i;
const words = (key: string) => key.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/_/g, " ");
const DATE =
  /\b(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})?)?/g;
const GAME_ID = /\b(\d{4})_(\d{2})_[A-Z]{2,3}_[A-Z]{2,3}\b/g;
const CLOCK = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
/** UUIDs, 0x hashes and hex runs that mix digits and letters. */
const HASH =
  /\b0x[0-9a-f]+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b[0-9a-f]{8,64}\b/gi;
const PLAIN_NUMBER = /^\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d{1,3})?\s*$/i;

/** @returns the unit a written suffix names */
export function unitOf(suffix: string): Unit {
  const s = suffix.toLowerCase();
  if (s === "%" || s === "pp" || s === "pct" || s.startsWith("per")) return "%";
  if (s.startsWith("dollar") || s.startsWith("usd")) return "$";
  if (s === "¢" || s.startsWith("cent")) return "¢";
  if (s === "bps" || s === "bp" || s.startsWith("basis")) return "bps";
  return s === "" ? "" : "points";
}

/**
 * @param text the text a number was found in
 * @param at where the number starts
 * @returns the sign written against it ("-3", "−$3", "$-3"), and whether a "$" is
 */
export function signAt(text: string, at: number): { sign: -1 | 0 | 1; dollar: boolean } {
  let i = at - 1;
  let sign: -1 | 0 | 1 = 0;
  let dollar = false;
  for (let k = 0; k < 2 && i >= 0; k += 1) {
    const c = text.charAt(i);
    if (c === "$" && !dollar) dollar = true;
    else if (sign === 0 && (c === "-" || c === "–" || c === "—" || c === "+")) {
      // After a digit, a letter or a unit it joins two things ("3-7", "T-90"): not a sign.
      if (/[\p{L}\p{N}_%¢)*]/u.test(text.charAt(i - 1))) break;
      sign = c === "+" ? 1 : -1;
    } else break;
    i -= 1;
  }
  return { sign, dollar };
}

/** @returns everything the results state, ready to look up */
export function evidenceIn(results: readonly unknown[]): Evidence {
  const bins = new Map<string, number[]>();
  const strings: string[] = [];
  const dates = new Set<string>();
  const years = new Set<string>();
  const weeks = new Set<number>();
  const ids = new Set<string>();
  const add = (v: number, unit: Unit, lossSize: boolean): void => {
    if (!Number.isFinite(v)) return;
    const sign: Sign = v < 0 ? "negative" : v > 0 ? "positive" : "zero";
    for (const k of lossSize ? [`${unit}|${sign}`, `${unit}|${sign}|loss`] : [`${unit}|${sign}`]) {
      const bin = bins.get(k);
      if (bin) bin.push(Math.abs(v));
      else bins.set(k, [Math.abs(v)]);
    }
  };
  const readText = (s: string, labelled: boolean): void => {
    const body = s
      .replace(DATE, (_m, y: string, m: string, d: string) => {
        dates.add(`${m}-${d}`).add(`${y}-${m}-${d}`);
        years.add(y);
        return " ";
      })
      .replace(GAME_ID, (_m, y: string, w: string) => {
        years.add(y);
        weeks.add(Number(w));
        return " ";
      })
      .replace(HASH, (m) => (/^\d+$/.test(m) ? m : " "))
      .replace(CLOCK, " ");
    for (const m of body.matchAll(NUMBER)) {
      const digits = m[0].replace(/,/g, "");
      if (digits.length >= ID_DIGITS && !digits.includes(".")) {
        ids.add(digits);
        continue;
      }
      const { sign, dollar } = signAt(body, m.index);
      const end = m.index + m[0].length;
      const v = Number(digits) * (sign || 1);
      const lossSize =
        labelled ||
        LOSS_NEAR.test(body.slice(Math.max(0, m.index - 40), Math.min(body.length, end + 12)));
      const unit = dollar ? "$" : unitOf(UNIT.exec(body.slice(end, end + 24))?.[1] ?? "");
      add(v, unit, lossSize);
      if (unit === "%" || unit === "¢" || unit === "points") add(v / 100, "", lossSize);
      if (unit === "bps") add(v / 10_000, "", lossSize);
    }
  };
  const walk = (v: unknown, key: string, lossSize: boolean, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (typeof v === "number") {
      add(v, "", lossSize);
      if (/pct|percent/i.test(key)) add(v, "%", lossSize);
      else if (/cents/i.test(key)) add(v, "¢", lossSize);
      else if (/bps/i.test(key)) add(v, "bps", lossSize);
    } else if (typeof v === "string") {
      const s = plainText(v);
      strings.push(s);
      if (s.length < ID_DIGITS && PLAIN_NUMBER.test(s)) walk(Number(s), key, lossSize, depth + 1);
      else readText(s, lossSize);
    } else if (Array.isArray(v)) for (const x of v) walk(x, key, lossSize, depth + 1);
    else if (v && typeof v === "object") {
      const entries = Object.entries(v);
      // A row that names itself ({limit: "daily loss limit", usedUsd: 0}) labels its own amounts.
      const named = entries.some(
        ([k, x]) => typeof x === "string" && ROW_NAME.test(k) && LOSS_WORD.test(x.slice(0, 80)),
      );
      for (const [k, x] of entries) {
        const label = words(k);
        walk(x, k, LOSS_WORD.test(label) || (named && ROW_VALUE.test(label)), depth + 1);
      }
    }
  };
  for (const r of results) walk(r, "", false, 0);
  for (const bin of bins.values()) bin.sort((a, b) => a - b);
  return {
    dates,
    years,
    weeks,
    ids,
    text: strings.join(" \n ").toLowerCase(),
    has(size, tol, unit, sign, lossSizeOnly = false) {
      const bin = bins.get(`${unit}|${sign}${lossSizeOnly ? "|loss" : ""}`);
      if (!bin) return false;
      let lo = 0;
      let hi = bin.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if ((bin[mid] ?? 0) < size - tol) lo = mid + 1;
        else hi = mid;
      }
      return lo < bin.length && (bin[lo] ?? Infinity) <= size + tol;
    },
  };
}
