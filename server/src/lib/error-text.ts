/**
 * Purpose: the text a script prints when it exits on an error, including
 * the cause chain. Drizzle wraps every database error as "Failed query: …"
 * and keeps the Postgres error (its message, code and detail) only in
 * `cause`, so printing `message` alone hides why the query failed.
 */

const MAX_DEPTH = 4;

function field(e: Error, key: "code" | "detail"): string | undefined {
  const v = (e as unknown as Record<string, unknown>)[key];
  return typeof v === "string" && v !== "" ? v : undefined;
}

/** The error's message (or stack), its code and detail, then each cause. */
export function errorText(e: unknown, opts: { stack?: boolean } = {}, depth = 0): string {
  if (!(e instanceof Error)) return String(e);
  const code = field(e, "code");
  const detail = field(e, "detail");
  let head = opts.stack && depth === 0 ? (e.stack ?? e.message) : e.message;
  if (code) head += ` [${code}]`;
  if (detail) head += ` (${detail})`;
  if (e.cause === undefined || depth >= MAX_DEPTH) return head;
  return `${head}\n  caused by: ${errorText(e.cause, opts, depth + 1)}`;
}
