/**
 * Task 032 — the faithfulness check, deterministic. Every number in an
 * answer (a price, probability, EV, size, dollar amount, count) and every
 * named fact (a call, a label, a team or player name) must come from a
 * tool result of the same turn. Numbers match within the precision they
 * are written to, in any of their usual forms (62% is 0.62; 42¢ is 0.42;
 * 3.5 points is 0.035), or appear word for word in a tool's text. Identifiers, dates and list numbering are not
 * claims. An answer that fails is never shown as it is.
 */

export interface Unsupported {
  text: string;
  kind: "number" | "name" | "call";
}
export interface Faithfulness {
  ok: boolean;
  checked: number;
  unsupported: Unsupported[];
}

const CALLS = ["Actionable", "Investigate", "Wait", "Pass"];
const NUMBER =
  /(?<![\w.-])([−-]?)(\$)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(%|¢|bps|basis points|points?|pts|cents?)?(?![\w-])/gi;
const IDENTIFIER =
  /\b[\w.-]*(?:_|tok-|[A-Z]{1,2}-[0-9a-f]{4,})[\w.-]*\b|\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?\b|\b\d{1,2}:\d{2}(?::\d{2})?\b|^\s*\d+[.)]\s/gm;
const STOP = new Set(
  "The A An In On At Of For And But Or If With After Before During Mantua Mantua's Sunday Monday Tuesday Wednesday Thursday Friday Saturday Week NFL EV I You It This That These Those Here There Paper Live Yes No Not None Note Source Sources Table Market Model Polymarket UTC ET".split(
    " ",
  ),
);

/** Every number and string in the tool results, flattened. */
export function corpusOf(results: readonly unknown[]): { numbers: number[]; text: string } {
  const numbers: number[] = [];
  const strings: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "number" && Number.isFinite(v)) numbers.push(v);
    else if (typeof v === "string") {
      strings.push(v);
      const n = Number(v);
      if (v.trim() !== "" && Number.isFinite(n)) numbers.push(n);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  results.forEach(walk);
  return { numbers, text: strings.join(" \n ").toLowerCase() };
}

/** The forms a written number may take in the results, with the tolerance its precision allows. */
function candidates(raw: string, decimals: number, unit: string): { v: number; tol: number }[] {
  const v = Number(raw.replace(/,/g, ""));
  const half = 0.5 * 10 ** -decimals + 1e-9;
  const u = unit.toLowerCase();
  if (u === "%")
    return [
      { v: v / 100, tol: half / 100 },
      { v, tol: half },
    ];
  if (u === "¢" || u.startsWith("cent"))
    return [
      { v: v / 100, tol: half / 100 },
      { v, tol: half },
    ];
  if (u.startsWith("point") || u === "pts")
    return [
      { v: v / 100, tol: half / 100 },
      { v, tol: half },
    ];
  if (u === "bps" || u === "basis points")
    return [
      { v: v / 10_000, tol: half / 10_000 },
      { v, tol: half },
    ];
  return [{ v, tol: half }];
}

/**
 * @param answer the assistant's text
 * @param results this turn's tool results
 * @returns what the answer states that no tool result holds
 */
export function checkFaithfulness(answer: string, results: readonly unknown[]): Faithfulness {
  const { numbers, text } = corpusOf(results);
  const body = answer.replace(IDENTIFIER, " ");
  const unsupported: Unsupported[] = [];
  let checked = 0;
  for (const m of body.matchAll(NUMBER)) {
    const [whole, , , int = "", frac = "", unit = ""] = m;
    checked += 1;
    const quoted = new RegExp(`(^|[^\\d.])${(int + frac).replace(".", "\\.")}($|[^\\d])`).test(
      text,
    );
    const ok =
      quoted ||
      candidates(int + frac, Math.max(frac.length - 1, 0), unit).some((c) =>
        numbers.some((r) => Math.abs(Math.abs(r) - Math.abs(c.v)) <= c.tol),
      );
    if (!ok) unsupported.push({ text: whole.trim(), kind: "number" });
  }
  for (const call of CALLS)
    if (new RegExp(`\\b${call}\\b`).test(body)) {
      checked += 1;
      if (!text.includes(call.toLowerCase())) unsupported.push({ text: call, kind: "call" });
    }
  for (const name of body.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z.'’-]+)+\b/g) ?? []) {
    const words = name.split(/\s+/).filter((w) => !STOP.has(w) && !CALLS.includes(w));
    if (words.length < 2) continue;
    checked += 1;
    if (!text.includes(words.join(" ").toLowerCase()))
      unsupported.push({ text: words.join(" "), kind: "name" });
  }
  return { ok: unsupported.length === 0, checked, unsupported };
}
