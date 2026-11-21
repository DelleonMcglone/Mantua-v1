/**
 * Task 011 — comparing a reproduction with its original run: every number
 * equal within a tolerance, every string and boolean equal, the same
 * shape, ignoring named keys (timestamps, run ids). Returns the
 * differences by path, at most `limit`. Pure.
 */

export function compareRuns(
  a: unknown,
  b: unknown,
  ignore: readonly string[],
  tol = 1e-12,
  limit = 20,
): string[] {
  const out: string[] = [];
  const walk = (x: unknown, y: unknown, path: string): void => {
    if (out.length >= limit) return;
    if (typeof x === "number" && typeof y === "number") {
      const same =
        (Number.isNaN(x) && Number.isNaN(y)) || Math.abs(x - y) <= tol * Math.max(1, Math.abs(x));
      if (!same) out.push(`${path}: ${String(x)} vs ${String(y)}`);
      return;
    }
    if (Array.isArray(x) && Array.isArray(y)) {
      if (x.length !== y.length)
        out.push(`${path}: length ${String(x.length)} vs ${String(y.length)}`);
      x.forEach((v, i) => {
        walk(v, y[i], path ? `${path}.${String(i)}` : String(i));
      });
      return;
    }
    if (x && y && typeof x === "object" && typeof y === "object") {
      const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(
        (k) => !ignore.includes(k),
      );
      for (const k of keys)
        walk(
          (x as Record<string, unknown>)[k],
          (y as Record<string, unknown>)[k],
          path ? `${path}.${k}` : k,
        );
      return;
    }
    if (x !== y) out.push(`${path}: ${JSON.stringify(x)} vs ${JSON.stringify(y)}`);
  };
  walk(a, b, "");
  return out;
}
