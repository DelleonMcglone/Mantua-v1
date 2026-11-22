/**
 * Task 021 — the writer that keeps prose tied to fields. A value reaches
 * a sentence or a row only through a field path of the input
 * (`assessment.…`, `facts.…`, `detail.…`), and the writer records which
 * paths each sentence used. The templates hold no numbers of their own.
 */

import type { Row, SectionId, Sentence, ThesisInput } from "./types.ts";
import { SECTION_IDS } from "./types.ts";

export type Value = string | number | boolean | null | undefined | Value[] | { [k: string]: Value };
/** A formatted value and the field it came from. */
export interface Part {
  text: string;
  field: string;
}

/**
 * @param input the thesis input
 * @param path a dotted path, numeric parts indexing arrays
 * @returns the value there, or undefined
 */
export function valueAt(input: ThesisInput, path: string): Value {
  let v = input as unknown as Value;
  for (const k of path.split(".")) {
    if (v === null || v === undefined || typeof v !== "object") return undefined;
    v = Array.isArray(v) ? v[Number(k)] : v[k];
  }
  return v;
}

const num = (v: Value): number => (typeof v === "number" ? v : NaN);
const text = (v: Value): string =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : "";
export const FORMATS = {
  /** A probability as a percentage with one decimal. */
  pct: (v: Value): string => `${(num(v) * 100).toFixed(1)}%`,
  /** A price in whole cents. */
  cents: (v: Value): string => `${String(Math.round(num(v) * 100))}¢`,
  /** A number as stored. */
  num: (v: Value): string => String(num(v)),
  /** A number as stored, with its sign. */
  signed: (v: Value): string => `${num(v) >= 0 ? "+" : "−"}${String(Math.abs(num(v)))}`,
  /** Dollars as stored. */
  usd: (v: Value): string => `${num(v) < 0 ? "−" : ""}$${String(Math.abs(num(v)))}`,
  /** A time to the minute, UTC. */
  time: (v: Value): string => `${new Date(num(v)).toISOString().slice(0, 16)}Z`,
  /** A string in capitals. */
  upper: (v: Value): string => text(v).toUpperCase(),
  /** A string as stored; a list joined with semicolons. */
  str: (v: Value): string => (Array.isArray(v) ? v.map(text).join("; ") : text(v)),
} as const;
export type Format = keyof typeof FORMATS;

/** @param input the thesis input */
export function writer(input: ThesisInput) {
  const sections = Object.fromEntries(SECTION_IDS.map((s) => [s, [] as Row[]])) as Record<
    SectionId,
    Row[]
  >;
  const sentences: Sentence[] = [];
  const get = (path: string): Value => valueAt(input, path);
  return {
    sections,
    sentences,
    get,
    /** Whether the field holds a value. */
    has: (path: string): boolean => get(path) !== null && get(path) !== undefined,
    /** A formatted field, for use inside `say`. */
    f: (format: Format, field: string): Part => ({ text: FORMATS[format](get(field)), field }),
    /** A structured row of a section. */
    row(section: SectionId, label: string, field: string, source: string): void {
      const v = get(field);
      sections[section].push({
        label,
        value: Array.isArray(v) ? FORMATS.str(v) : typeof v === "object" ? null : (v ?? null),
        field,
        source,
      });
    },
    /** Literal text with formatted fields: the text and the fields it used. */
    t(strings: TemplateStringsArray, ...parts: Part[]): { text: string; fields: string[] } {
      const text = strings.reduce((a, x, i) => a + x + (parts[i]?.text ?? ""), "");
      return { text: text.replace(/\s+/g, " ").trim(), fields: parts.map((p) => p.field) };
    },
    /** Several pieces as one sentence, with a closing full stop; `last` joins the final piece. */
    join(
      pieces: { text: string; fields: string[] }[],
      sep = "; ",
      last = sep,
    ): { text: string; fields: string[] } {
      const head = pieces.slice(0, -1).map((x) => x.text);
      const tail = pieces.at(-1)?.text ?? "";
      return {
        text: `${head.length ? `${head.join(sep)}${last}` : ""}${tail}.`,
        fields: pieces.flatMap((x) => x.fields),
      };
    },
    /** A sentence of a section. `also` names fields the sentence rests on without quoting. */
    say(section: SectionId, s: { text: string; fields: string[] }, also: string[] = []): void {
      const text = `${s.text.charAt(0).toUpperCase()}${s.text.slice(1)}`;
      sentences.push({ section, text, fields: [...new Set([...s.fields, ...also])] });
    },
  };
}
export type Writer = ReturnType<typeof writer>;
