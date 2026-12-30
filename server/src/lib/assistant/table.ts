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

// ── A result in full, beside an answer whose model did not read it (B4) ──────

const MAX_FULL_ROWS = 40;
const MAX_COLUMNS = 10;
/** The question's own input, and the stand-ins a model is given in place of ids. */
const NOT_SHOWN = new Set(["input", "game", "contract"]);
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

/** An object's plain values under dotted names, its lists apart. */
function flat(
  o: Obj,
  at = "",
  depth = 0,
): { cells: [string, unknown][]; lists: [string, Obj[]][] } {
  const cells: [string, unknown][] = [];
  const lists: [string, Obj[]][] = [];
  for (const [k, v] of Object.entries(o)) {
    if (depth === 0 && NOT_SHOWN.has(k)) continue;
    const name = at + k;
    if (Array.isArray(v) && v.length > 0 && v.every(isObj)) lists.push([name, v]);
    else if (Array.isArray(v)) cells.push([name, v.length === 0 ? "none" : v.map(cell).join("; ")]);
    else if (isObj(v) && depth < 3) {
      const inner = flat(v, `${name}.`, depth + 1);
      cells.push(...inner.cells);
      lists.push(...inner.lists);
    } else if (v !== undefined) cells.push([name, v]);
  }
  return { cells, lists };
}

const longCell = (v: unknown): string =>
  (v === null ? "—" : scalar(v) ? String(v) : JSON.stringify(v))
    .replaceAll("|", "\\|")
    .replace(/\s*\n\s*/g, " ")
    .slice(0, 400);

function listTable(name: string, rows: readonly Obj[]): string[] {
  const flats = rows.slice(0, MAX_FULL_ROWS).map((r) => {
    const f = flat(r, "", 1);
    return new Map<string, unknown>([
      ...f.cells,
      ...f.lists.map(([k, l]): [string, unknown] => [k, `${String(l.length)} entries`]),
    ]);
  });
  const all = [...new Set(flats.flatMap((m) => [...m.keys()]))];
  const keys = all.slice(0, MAX_COLUMNS);
  const more = [
    ...(rows.length > MAX_FULL_ROWS ? [`${String(rows.length - MAX_FULL_ROWS)} more rows`] : []),
    ...(all.length > keys.length ? [`also held: ${all.slice(MAX_COLUMNS).join(", ")}`] : []),
  ];
  return [
    "",
    `${name}:`,
    "",
    `| ${keys.join(" | ")} |`,
    `| ${keys.map(() => "---").join(" | ")} |`,
    ...flats.map((m) => `| ${keys.map((k) => longCell(m.get(k) ?? null)).join(" | ")} |`),
    ...(more.length > 0 ? ["", `Not listed: ${more.join("; ")}.`] : []),
  ];
}

/** @returns every value of each result as markdown tables; what is cut is said */
export function tablesOf(results: readonly Sourced[]): string {
  return results
    .map((r) => {
      const { cells, lists } = isObj(r.data)
        ? flat(r.data)
        : { cells: [["result", r.data] as [string, unknown]], lists: [] };
      const parts = [`**${r.tool}** (${r.resultId})`];
      if (cells.length > 0)
        parts.push(
          "",
          "| field | value |",
          "| --- | --- |",
          ...cells.map(([k, v]) => `| ${k} | ${longCell(v)} |`),
        );
      for (const [name, rows] of lists) parts.push(...listTable(name, rows));
      if (cells.length === 0 && lists.length === 0) parts.push("", "No values to show.");
      return parts.join("\n");
    })
    .join("\n\n");
}
