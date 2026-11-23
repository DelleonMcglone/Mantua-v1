/**
 * Task 032 — the fallback when an answer fails its checks twice: the tool
 * results themselves as a plain table, each labeled with its result id
 * and tool, so nothing unchecked is shown. Scalars are listed as they
 * are; lists show their first rows' scalar fields. Pure.
 */

export interface Sourced {
  resultId: string;
  tool: string;
  data: unknown;
}

const MAX_ROWS = 12;
const scalar = (v: unknown): v is string | number | boolean | null =>
  v === null || ["string", "number", "boolean"].includes(typeof v);
const cell = (v: unknown): string =>
  (v === null ? "—" : scalar(v) ? String(v) : JSON.stringify(v))
    .replaceAll("|", "\\|")
    .slice(0, 80);

function rowsOf(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data))
    return data
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .slice(0, MAX_ROWS);
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    const list = Object.values(o).find(
      (v) => Array.isArray(v) && v.some((x) => x && typeof x === "object"),
    );
    return list ? rowsOf(list) : [o];
  }
  return [];
}

/**
 * @param results this turn's tool results
 * @returns markdown: one small table per result
 */
export function resultsTable(results: readonly Sourced[]): string {
  const parts = [
    "The answer could not be checked against Mantua's data, so here is the data exactly as the tools returned it.",
  ];
  for (const r of results) {
    const rows = rowsOf(r.data);
    const keys = [
      ...new Set(rows.flatMap((x) => Object.keys(x).filter((k) => scalar(x[k])))),
    ].slice(0, 8);
    parts.push("", `**${r.tool}** (${r.resultId})`, "");
    if (rows.length === 0 || keys.length === 0) {
      parts.push(scalar(r.data) ? cell(r.data) : "No values to show.");
      continue;
    }
    parts.push(`| ${keys.join(" | ")} |`, `| ${keys.map(() => "---").join(" | ")} |`);
    for (const x of rows) parts.push(`| ${keys.map((k) => cell(x[k])).join(" | ")} |`);
  }
  return parts.join("\n");
}
