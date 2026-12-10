/**
 * Task 117 — a small shape checker for tool results before a card draws
 * them.
 *
 * A card dereferences its result (`result.games.map`, `t.pnlUsd.toFixed`);
 * a result without those parts throws during render. A spec names the
 * parts a card cannot draw without, by path: `"games"` is a field,
 * `"games[].bps"` is that field of every element. A type may end in `?`
 * (null allowed) or `??` (null or absent allowed). What lies under a null
 * or absent parent is not checked: the parent's own entry decides whether
 * that is allowed. A list element a path reads into must be an object. The client has no schema library; this, with guards.ts,
 * is the validation layer. Pure.
 */
import { rec } from "../visualizations/guards.ts";

type Base = "array" | "object" | "number" | "string" | "boolean";
export type ShapeType = Base | `${Base}?` | `${Base}??`;
export type ShapeSpec = Readonly<Record<string, ShapeType>>;

const isBase = (v: unknown, base: Base): boolean =>
  base === "array"
    ? Array.isArray(v)
    : base === "object"
      ? rec(v) !== null
      : base === "number"
        ? typeof v === "number" && Number.isFinite(v)
        : typeof v === base;

function accepts(v: unknown, type: ShapeType): boolean {
  if (type.endsWith("??"))
    return v === null || v === undefined || isBase(v, type.slice(0, -2) as Base);
  if (type.endsWith("?")) return v === null || isBase(v, type.slice(0, -1) as Base);
  return isBase(v, type as Base);
}

/** Stands for a list element that is not an object where a path reads into it. */
const NOT_AN_OBJECT = Symbol("not an object");

/**
 * Every value a path reaches. A null or absent parent reaches nothing; an
 * element of a list the path reads into must be an object, so one that is
 * not (a `null` in `legs`) is reached as a value no type accepts.
 */
function reach(root: unknown, segments: readonly string[]): unknown[] {
  let at: unknown[] = [root];
  for (const [i, raw] of segments.entries()) {
    const each = raw.endsWith("[]");
    const key = each ? raw.slice(0, -2) : raw;
    const last = i === segments.length - 1;
    at = at.flatMap((parent) => {
      if (parent === NOT_AN_OBJECT) return [parent];
      const obj = rec(parent);
      if (!obj) return [];
      const value = obj[key];
      if (!each) return last ? [value] : value === null || value === undefined ? [] : [value];
      if (!Array.isArray(value)) return [];
      return last ? (value as unknown[]) : value.map((el) => rec(el) ?? NOT_AN_OBJECT);
    });
  }
  return at;
}

/**
 * @param data a tool result
 * @param spec the parts a card needs, by path
 * @returns the first path that is missing or of the wrong type, or null when the result conforms
 */
export function firstProblem(data: unknown, spec: ShapeSpec): string | null {
  if (rec(data) === null) return "(result)";
  for (const [path, type] of Object.entries(spec)) {
    if (reach(data, path.split(".")).some((v) => !accepts(v, type))) return path;
  }
  return null;
}
