/**
 * A frozen copy of plain data. A caller's object is read once, here, and
 * only the copy is checked and used afterwards: an accessor or a proxy that
 * answers differently on a second read changes nothing. Pure.
 */

/** More values than any request holds: a cycle or a hostile object ends here instead of running on. */
const MAX_VALUES = 500_000;
const MAX_DEPTH = 40;

/**
 * Copy primitives, arrays, maps and objects; each property is read exactly
 * once. An object keeps its own enumerable string-named properties.
 * @param given what the caller passed
 * @returns the copy: every array and object in it is frozen
 * @throws on a function, a symbol, a cycle, or more data than a request can hold
 */
export function plainCopy<T>(given: T): T {
  let left = MAX_VALUES;
  const copy = (x: unknown, depth: number): unknown => {
    left -= 1;
    if (left < 0 || depth > MAX_DEPTH)
      throw new Error("the input is too large or refers to itself");
    if (typeof x === "function" || typeof x === "symbol")
      throw new Error(`the input holds a ${typeof x}`);
    if (typeof x !== "object" || x === null) return x;
    if (Array.isArray(x)) {
      const given = x as readonly unknown[];
      const n = given.length;
      if (n > left) throw new Error("the input is too large or refers to itself");
      const out: unknown[] = [];
      for (let i = 0; i < n; i++) out.push(copy(given[i], depth + 1));
      return Object.freeze(out);
    }
    if (x instanceof Map) {
      const out = new Map<unknown, unknown>();
      for (const [k, v] of x as Map<unknown, unknown>)
        out.set(copy(k, depth + 1), copy(v, depth + 1));
      return out;
    }
    const o = x as Record<string, unknown>;
    // `fromEntries` defines own properties, so a key such as "__proto__" stays data.
    return Object.freeze(
      Object.fromEntries(Object.keys(o).map((k) => [k, copy(o[k], depth + 1)] as const)),
    );
  };
  return copy(given, 0) as T;
}
